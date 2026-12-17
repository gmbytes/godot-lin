"""Compile cumulative patches into a new, immutable, signed local release without replacing the host."""

import base64
import json
import shutil
import tempfile
import time

from tools.build.pipeline import LIN, fixed_digest, stage
from tools.build.rules import compile_patches
from tools.project import WEB, WINDOWS
from tools.release.catalog import digest, private_key, sign


def pointer(game, target, key, version, issued=None):
    """Bind selection and release digest to this exact binary as well as to the signing key."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    root = game.target(target)
    identity = json.loads((root / "identity.json").read_bytes())
    if issued is None:
        issued = time.time_ns() // 1_000_000
        path = root / "feed/current.json"
        if path.is_file():
            previous = json.loads(path.read_bytes()).get("issued", 0)
            if type(previous) is int and 0 < previous < 2**53 - 1:
                issued = max(issued, previous + 1)
    message = f"lin-update-v1|{identity['build']}|{key}|{version}|{issued}".encode("ascii")
    sig = private_key(game).sign(message, padding.PKCS1v15(), hashes.SHA256())
    return dict(release=key, version=version, issued=issued, signature=base64.b64encode(sig).decode("ascii"))


def patch(game, target, version=None, resources_only=False):
    root = game.target(target)
    preset = target == WEB or target.endswith(("-ios", "-macos"))
    if preset and not resources_only:
        raise ValueError("This backend uses bundled profiles. Re-export the fixed Web/Apple build.")
    if not (root / "fixed.sha256").exists():
        raise ValueError("Build the selected game and target before generating a patch")
    if version is None:
        version = game.versions[-1]
    if version not in game.versions:
        raise ValueError("Unknown update profile")
    compiler = LIN
    if target != WINDOWS and not preset:
        from tools.build.compiler import elf_compiler

        compiler = elf_compiler()
    library = root / ("lin.wasm" if target == WEB else ("game.dll" if target == WINDOWS else "libgame.so"))
    if target.endswith(("-ios", "-macos")):
        library = (
            game.packages(target) / "fixed" / ("libgame.a" if target.endswith("-ios") else "libgame.dylib")
        )
    releases = root / "feed/updates"
    releases.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        from pathlib import Path

        folder = Path(tmp)
        output = folder / "packages"
        work, versions = stage(game, target, "web" if target == WEB else "native", folder)
        if preset:
            from tools.build.rules import bundle

            bundle(work, versions)
        if fixed_digest(game, work) != (root / "fixed.sha256").read_text():
            raise ValueError(
                "game_bootstrap, game_state, game_rules_base, bindings or scene changed. Rebuild the fixed package."
            )
        if resources_only:
            previous = game.packages(target)
            if (root / "feed/current.json").exists():
                old = json.loads((root / "feed/current.json").read_bytes())
                key = old["release"]
                if len(key) != 64 or any(c not in "0123456789abcdef" for c in key):
                    raise ValueError("Bad release pointer")
                prior = releases / key
                if (prior / "manifest.json").is_file():
                    identity = json.loads((root / "identity.json").read_bytes())
                    if json.loads((prior / "manifest.json").read_bytes())["build"] == identity["build"]:
                        previous = prior
            raw = (previous / "manifest.json").read_bytes()
            old = json.loads(raw)
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding

            public = serialization.load_pem_public_key((root / "public.txt").read_bytes())
            public.verify((previous / "manifest.sig").read_bytes(), raw, padding.PKCS1v15(), hashes.SHA256())
            if old["build"] != digest(library) or sorted(map(int, old["profiles"])) != game.versions:
                raise ValueError("Resource-only release needs the same baseline and profile IDs")
            records = {}
            (output / "hot").mkdir(parents=True)
            for number, profile in old["profiles"].items():
                pid = profile["patch"]
                rec = old["patches"].get(str(pid), {})
                records[int(number)] = dict(
                    patch=pid, modules=profile["modules"], functions=rec.get("functions", 0)
                )
            for pid, record in old["patches"].items():
                rel = f"hot/v{int(pid):04d}/game.lbc"
                if digest(previous / rel) != record["sha256"]:
                    raise ValueError("Damaged patch")
                (output / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(previous / rel, output / rel)
        else:
            records = compile_patches(game, target, work, compiler, versions, output)
        sign(game, target, library, records, None if preset else root / "game.linmeta", packages=output)
        key = digest(output / "manifest.json")
        dest = releases / key
        if not dest.exists():
            output.rename(dest)
        else:
            # Never activate damaged cache content just because a directory already exists.
            for f in output.rglob("*"):
                if f.is_file() and digest(f) != digest(dest / f.relative_to(output)):
                    raise RuntimeError("Damaged cached release: " + str(dest))
        tmp_pointer = folder / "current.json"
        tmp_pointer.write_text(json.dumps(pointer(game, target, key, version)), encoding="ascii")
        tmp_pointer.replace(root / "feed/current.json")
        print("Release", key, "version", version, dest)
        return dest
