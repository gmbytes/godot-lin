"""Offline release format shared by all games. Private keys stay outside Godot and distributable files."""

import hashlib
import json
import re
import shutil

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from tools.project import GROUPS, LIN_VERSION, WEB, clean_build, generated

FORMATS = {
    "config": {".json"},
    "localization": {".json"},
    "textures": {".png", ".jpg", ".webp"},
    "audio": {".wav"},
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def describe(path):
    return {"size": path.stat().st_size, "sha256": digest(path)}


def private_key(game):
    path = game.key_dir / "dev_signing_key.pem"
    # Existing workspaces must keep using their signing identity after an upgrade.
    legacy = game.output / "keys/dev_signing_key.pem"
    if legacy != path and legacy.is_file() and legacy.read_bytes() != path.read_bytes():
        raise ValueError("Conflicting development keys for " + game.id)
    if path.exists():
        return serialization.load_pem_private_key(path.read_bytes(), password=None)
    path.parent.mkdir(exist_ok=True, parents=True)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with path.open("xb") as output:
        output.write(
            key.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
            )
        )
    return key


def resources(game, packages):
    dest = clean_build(packages / "resources")
    assets = {}
    for group in GROUPS:
        (dest / group).mkdir()
        src = game.path / "resources" / group
        for file in sorted(src.rglob("*")):
            if not file.is_file() or file.name.startswith("."):
                continue
            if not file.resolve().is_relative_to(src.resolve()):
                raise ValueError("Resource escaped package")
            path = file.relative_to(src).as_posix()
            if (
                file.suffix not in FORMATS[group]
                or not re.fullmatch(r"[A-Za-z0-9_/-]+\.[a-z]+", path)
                or not 0 < file.stat().st_size <= 16 * 1024 * 1024
            ):
                raise ValueError("Unsupported resource: " + path)
            if file.suffix == ".json" and (
                file.stat().st_size > 262144 or not isinstance(json.loads(file.read_bytes()), dict)
            ):
                raise ValueError("JSON asset must be a small object")
            logical = group + "/" + path.rsplit(".", 1)[0]
            if logical in assets:
                raise ValueError("Asset id collision: " + logical)
            target = dest / group / path
            target.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(file, target)
            assets[logical] = dict(file=group + "/" + path, **describe(target))
    return assets


def sign(game, target, binary, records, meta=None, packages=None, *, preset=False):
    root = game.target(target)
    fresh = packages is None
    packages = packages or game.packages(target)
    packages.mkdir(parents=True, exist_ok=True)
    preset = preset or target == WEB or target.endswith(("-ios", "-macos"))
    if preset:
        clean_build(packages / "hot")
    identity = dict(
        schema=2,
        lin=LIN_VERSION,
        game=game.id,
        channel="local",
        target=target,
        build=digest(binary),
        abi="",
        mode="preset" if preset else "lbc",
    )
    if meta:
        baseline = json.loads(meta.read_bytes())
        if baseline["target"] != target:
            raise ValueError("Lin metadata target mismatch")
        identity["abi"] = baseline["abi_hash"]
    key = private_key(game)
    manifest = dict(**identity, assets=resources(game, packages), profiles={}, patches={})
    for item in game.profiles:
        version = item["version"]
        rec = records[version]
        data = "config/" + item["data"]
        if data not in manifest["assets"]:
            raise ValueError("Missing configuration " + data)
        patch = rec["patch"]
        manifest["profiles"][str(version)] = dict(data=data, patch=patch, modules=rec["modules"])
        if patch:
            file = f"hot/v{patch:04d}/game.lbc"
            if not 0 < (packages / file).stat().st_size <= 1048576:
                raise ValueError("LBC exceeds native payload limit")
            manifest["patches"][str(patch)] = dict(
                file=file, functions=rec["functions"], **describe(packages / file)
            )
    raw = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()
    if len(raw) > 1048576:
        raise ValueError("Release manifest exceeds size limit")
    (packages / "manifest.json").write_bytes(raw)
    (packages / "manifest.sig").write_bytes(key.sign(raw, padding.PKCS1v15(), hashes.SHA256()))
    public = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    if fresh:
        (root / "identity.json").write_text(json.dumps(identity), encoding="utf8")
        (root / "public.txt").write_bytes(public)
    elif (
        identity != json.loads((root / "identity.json").read_bytes())
        or public != (root / "public.txt").read_bytes()
    ):
        raise ValueError("The fixed binary or signing key no longer matches the baseline")


def embed(game, target, project, addon):
    """Keep the trust anchor separate. Embedded resources use .bin to bypass format conversion."""
    p = game.packages(target)
    dest = generated(project, "packages")
    for file in ("public.txt", "identity.json"):
        shutil.copyfile(game.target(target) / file, addon / file)
    for file in ("manifest.json", "manifest.sig"):
        shutil.copyfile(p / file, dest / file)
    shutil.copytree(p / "hot", dest / "hot")
    for file in (p / "resources").rglob("*"):
        if file.is_file():
            path = dest / (file.relative_to(p).as_posix() + ".bin")
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, path)
