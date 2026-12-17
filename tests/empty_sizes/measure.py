"""Measure paired controls. Re-use templates but never take data from a playable demo or a build cache."""

import gzip
import hashlib
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

import brotli

from tests.empty_sizes import HERE as base
from tests.empty_sizes import ID
from tools import project
from tools.bundle import PRIVATE_MATERIAL

product = project.OUT / "games" / ID
keys = {
    "windows": "windows_x86_64",
    "linux": "linux_x86_64",
    "macos": "macos_aarch64",
    "android-arm64": "android_aarch64",
    "android": "android_x86_64",
    "web": "web_wasm32",
    "web-2d": "web_2d_wasm32",
    "wechat": "wechat_wasm32",
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


cache_file = base / "web_compression.json"
cache = json.loads(cache_file.read_bytes()) if cache_file.exists() else {}


def measure(key, variant):
    target = keys[key]
    folder = product / target / "packages/fixed" if variant == "lin" else base / "bare" / key / "fixed"
    record = {}
    if key.startswith("android") or key == "macos":
        archive = (
            next(folder.glob("*.apk"))
            if key.startswith("android")
            else base / "macos" / variant / (ID + ".zip")
        )
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            files = {
                info.filename: dict(
                    bytes=info.file_size, compressed=info.compress_size, sha256=sha(z.read(info))
                )
                for info in z.infolist()
                if not info.is_dir()
            }
            if key.startswith("android"):
                abi = "x86_64" if key == "android" else "arm64-v8a"
                assert {n.split("/")[1] for n in files if n.startswith("lib/")} == {abi}
                assert ("lib/" + abi + "/libgame.so" in files) == (variant == "lin")
                assert "lib/" + abi + "/libgodot_android.so" in files
                assert any("main." in n for n in files if n.startswith("assets/"))
                record["apk"] = archive.stat().st_size
            else:
                assert any(name.endswith("/libgame.dylib") for name in files) == (variant == "lin")
                record["zip"] = archive.stat().st_size
    else:
        dest = base / "packed" / variant
        dest.mkdir(parents=True, exist_ok=True)
        archive = dest / (target + ".zip")
        files = {}
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for path in sorted(folder.rglob("*")):
                if not path.is_file():
                    continue
                name = path.relative_to(folder).as_posix()
                assert path.suffix not in (".pem", ".key", ".pfx", ".linmeta", ".idsig", ".keystore")
                data = path.read_bytes()
                assert not PRIVATE_MATERIAL.search(data), name
                attr = zipfile.ZipInfo(name)
                attr.create_system = 3
                attr.external_attr = (0o100755 if name.endswith(".x86_64") else 0o100644) << 16
                z.writestr(attr, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
                files[name] = dict(
                    bytes=len(data), sha256=sha(data), compressed=z.getinfo(name).compress_size
                )
                if key.startswith("web"):
                    h = files[name]["sha256"]
                    if h not in cache:
                        br = brotli.compress(data, quality=11)
                        gz = gzip.compress(data, compresslevel=9, mtime=0)
                        assert brotli.decompress(br) == gzip.decompress(gz) == data
                        cache[h] = dict(raw=len(data), brotli_11=len(br), gzip_9=len(gz))
                    assert cache[h]["raw"] == len(data)
                    files[name].update({k: cache[h][k] for k in ("brotli_11", "gzip_9")})
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            assert all(sha(z.read(p)) == meta["sha256"] for p, meta in files.items())
        record["zip"] = archive.stat().st_size
    if key.startswith("web"):
        for metric in ("gzip_9", "brotli_11"):
            record[metric] = sum(x[metric] for x in files.values())
    if key == "wechat":
        for sub in ("main", "engine", "subpacks"):
            record[sub] = sum(
                x["bytes"]
                for p, x in files.items()
                if (p.split("/")[0] if p.startswith(("engine/", "subpacks/")) else "main") == sub
            )
    record["raw"] = sum(x["bytes"] for x in files.values())
    record["archive_sha256"] = sha(archive.read_bytes())
    record["archive_path"] = archive.relative_to(base.parent).as_posix()
    record["files"] = files
    return record


def pair(key):
    data = {v: measure(key, v) for v in ("lin", "bare")}
    p = data["lin"]
    q = data["bare"]
    metric = (
        "apk"
        if key.startswith("android")
        else ("brotli_11" if key.startswith("web") else ("raw" if key == "wechat" else "zip"))
    )
    for file, info in q["files"].items():
        if file.endswith(
            (
                ".exe",
                ".x86_64",
                "/libgodot_android.so",
                "godot.wasm",
                "godot.wasm.br",
                "/MacOS/empty_probe",
                "godot.js",
            )
        ):
            assert p["files"][file]["sha256"] == info["sha256"], file
    print(
        key,
        metric,
        "bare",
        round(q[metric] / 2**20, 4),
        "lin",
        round(p[metric] / 2**20, 4),
        "delta (KiB)",
        round((p[metric] - q[metric]) / 1024, 2),
        "raw",
        round(p["raw"] / 2**20, 4),
        "zip",
        round(p.get("zip", 0) / 2**20, 4),
        flush=True,
    )
    data["comparison"] = metric
    return keys[key], data


def main():
    with ThreadPoolExecutor(max_workers=3) as pool:
        result = dict(pool.map(pair, keys))
    ios = product / "ios_aarch64/packages/fixed/libgame.a"
    result["ios_aarch64"] = dict(library_only=ios.stat().st_size, sha256=sha(ios.read_bytes()), ipa=None)
    (base / "measurements.json").write_text(json.dumps(result, indent=2), encoding="utf8")
    cache_file.write_text(json.dumps(cache, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
