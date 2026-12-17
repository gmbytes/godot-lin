"""Audit packaged baseline bytes and the selected signed feed for every built platform."""

import argparse
import base64
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

if __name__ == "__main__" and not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.project import LIN_VERSION, TARGETS, WEB, Game, MiniGame, Web2D


def require(ok, detail):
    if not ok:
        raise ValueError(f"Package check failed: {detail}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verify_manifest(folder, identity, public):
    data = (folder / "manifest.json").read_bytes()
    sig = (folder / "manifest.sig").read_bytes()
    public.verify(sig, data, padding.PKCS1v15(), hashes.SHA256())
    manifest = json.loads(data)
    require(all(manifest.get(k) == v for k, v in identity.items()), folder)
    if identity["mode"] == "preset":
        require(
            not manifest["patches"] and all(p["patch"] == 0 for p in manifest["profiles"].values()), folder
        )
    expected = {"packages/manifest.json": data, "packages/manifest.sig": sig}
    for group, prefix in [("assets", "resources/"), ("patches", "")]:
        for ref in manifest[group].values():
            name = prefix + ref["file"]
            path = (folder / name).resolve()
            require(path.is_relative_to(folder.resolve()), name)
            body = path.read_bytes()
            require(len(body) == ref["size"] and sha(body) == ref["sha256"], path)
            expected["packages/" + name + (".bin" if group == "assets" else "")] = body
    listed = {p for p in expected if p.endswith(".lbc")}
    actual = {"packages/" + p.relative_to(folder).as_posix() for p in (folder / "hot").rglob("*.lbc")}
    require(listed == actual, folder / "hot")
    return manifest, expected


def verify_feed(root, identity, public):
    feed = root / "feed"
    choice = json.loads((feed / "current.json").read_bytes())
    key = choice["release"]
    message = f"lin-update-v1|{identity['build']}|{key}|{choice['version']}|{choice['issued']}".encode(
        "ascii"
    )
    public.verify(
        base64.b64decode(choice["signature"], validate=True), message, padding.PKCS1v15(), hashes.SHA256()
    )
    require(re.fullmatch("[0-9a-f]{64}", key), key)
    folder = feed / "updates" / key
    manifest, files = verify_manifest(folder, identity, public)
    require(
        sha(files["packages/manifest.json"]) == key and str(choice["version"]) in manifest["profiles"], key
    )
    return choice["version"]


def verify_export(game, target, require_feed):
    root = game.target(target)
    packages = root / "packages"
    dest = packages / "fixed"
    raw = (root / "identity.json").read_bytes()
    identity = json.loads(raw)
    mode = "preset" if target == WEB or target.endswith(("-ios", "-macos")) else "lbc"
    for k, v in dict(lin=LIN_VERSION, game=game.id, mode=mode, target=target).items():
        require(identity[k] == v, f"{root} {k}")
    pem = (root / "public.txt").read_bytes()
    public = serialization.load_pem_public_key(pem)
    manifest, files = verify_manifest(packages, identity, public)
    files.update({"addons/godot_lin/identity.json": raw, "addons/godot_lin/public.txt": pem})
    require(set(map(int, manifest["profiles"])) == set(game.versions), "profile IDs")
    for f in packages.rglob("*"):
        require(f.suffix.lower() not in (".pem", ".keystore", ".key", ".pfx"), f)
    if target.endswith("-android") or isinstance(game, MiniGame):
        if target.endswith("-android"):
            abi = "arm64-v8a" if target.startswith("aarch64") else "x86_64"
            apk = dest / (game.product + "_" + abi.replace("-", "_") + ".apk")
            prefix = "assets/"
            archive = apk
        else:
            prefix = ""
            archive = dest / "engine/godot.zip"
        with zipfile.ZipFile(archive) as z:
            binary = z.read("lib/" + abi + "/libgame.so") if prefix else (dest / "lin.wasm").read_bytes()
            for name, body in files.items():
                require(z.read(prefix + name) == body, name)
            require(not any(f.endswith((".pem", ".keystore", ".key", ".pfx")) for f in z.namelist()), archive)
    elif target.endswith(("-ios", "-macos")):
        filename = "libgame.a" if target.endswith("-ios") else "libgame.dylib"
        binary = (dest / filename).read_bytes()
        files["addons/godot_lin/bin/" + filename] = binary
        for name, body in files.items():
            require((root / "project" / name).read_bytes() == body, name)
    else:
        library = {"x86_64-windows": "game.dll", "x86_64-linux": "libgame.so", WEB: "lin.wasm"}[target]
        binary = (dest / library).read_bytes()
        pack = (dest / ("game.pck" if target == WEB else game.product + ".pck")).read_bytes()
        for name, body in files.items():
            require(body in pack, name)
        require(b"-----BEGIN " + b"PRIVATE KEY-----" not in pack, "unexpected private key")
    require(sha(binary) == identity["build"], root / "identity.json")
    version = None
    if require_feed or (root / "feed/current.json").exists():
        version = verify_feed(root, identity, public)
    return dict(
        mode=mode,
        lin=identity["lin"],
        build=identity["build"],
        assets=len(manifest["assets"]),
        patches=len(manifest["patches"]),
        selected=version,
    )


def check(game, require_feed=False):
    reports = {}
    for variant, target in [*((game, t) for t in TARGETS), (Web2D(game.id), WEB), (MiniGame(game.id), WEB)]:
        folder = variant.target(target).name
        reports[folder] = verify_export(variant, target, require_feed)
        print("PASS", game.id, folder, reports[folder]["mode"], "feed", reports[folder]["selected"])
    require(
        len({r["build"] for k, r in reports.items() if k.endswith("_wasm32")}) == 1,
        "Web/WeChat Lin WASM mismatch",
    )
    (game.output / "package_report.json").write_text(json.dumps(reports, indent=2), encoding="utf8")
    print("PASS", game.id, len(reports), "package targets on Lin", LIN_VERSION)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("game")
    cli.add_argument("--require-feed", action="store_true")
    args = cli.parse_args()
    check(Game(args.game), args.require_feed)
