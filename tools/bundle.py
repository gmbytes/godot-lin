"""Create local source and playable ZIPs. Never publish or archive signing material."""

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import zipfile
from pathlib import Path

if __name__ == "__main__" and not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.build.pipeline import LIN
from tools.naming import ignored
from tools.project import DIST, LIN_VERSION, OUT, ROOT, SOURCE_DIRS, SOURCE_FILES, Game

# Engine cryptography libraries contain PEM header literals without keys.
PRIVATE_MATERIAL = re.compile(
    rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\r\n]+[a-zA-Z0-9+/=\s]{48,}-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----"
)
BANNED = {".pem", ".pfx", ".key", ".keystore", ".jks", ".pyc", ".env", ".linmeta"}


def archive(name, entries):
    DIST.mkdir(parents=True, exist_ok=True)
    dest = DIST / (name + ".zip")
    names = set()
    with tempfile.TemporaryDirectory(dir=DIST) as temp:
        tmp = Path(temp) / dest.name
        with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for relative, file in entries:
                item = Path(relative)
                if (
                    item.is_absolute()
                    or ".." in item.parts
                    or file.suffix.lower() in BANNED
                    or file.name in (".env", "export_credentials.cfg")
                    or file.is_symlink()
                    or not file.resolve().is_relative_to(ROOT.resolve())
                    or relative.casefold() in names
                ):
                    raise ValueError("Unexpected archive entry " + relative)
                info = zipfile.ZipInfo.from_file(file, item.as_posix())
                info.create_system = 3
                info.external_attr = (0o100755 if file.suffix in (".x86_64", ".sh") else 0o100644) << 16
                data = file.read_bytes()
                if PRIVATE_MATERIAL.search(data):
                    raise ValueError("Private key in " + relative)
                z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
                names.add(relative.casefold())
        with zipfile.ZipFile(tmp) as z:
            if not names or z.testzip() is not None:
                raise RuntimeError("Invalid ZIP: " + str(tmp))
        os.replace(tmp, dest)
    checksum = hashlib.sha256(dest.read_bytes()).hexdigest()
    dest.with_suffix(".zip.sha256").write_text(checksum + "  " + dest.name + "\n", encoding="ascii")
    print(dest, len(names), "files", dest.stat().st_size, "bytes")


def sources():
    for name in SOURCE_FILES:
        yield name, ROOT / name
    for folder in SOURCE_DIRS:
        for file in sorted((ROOT / folder).rglob("*")):
            relative = file.relative_to(ROOT)
            if not file.is_file() or ignored(relative) or file.name == "export_credentials.cfg":
                continue
            if file.suffix.lower() in BANNED or file.name in (".env", "project.private.config.json"):
                raise ValueError("Keep private files out of source directories: " + str(relative))
            yield relative.as_posix(), file


def playable(game, platform):
    root = game.output / platform
    folder = root / "packages/fixed"
    identity = json.loads((root / "identity.json").read_bytes())
    if identity["game"] != game.id or identity["lin"] != LIN_VERSION:
        raise ValueError("Rebuild " + str(root))
    if platform == "wechat_wasm32":
        from tools.exporters.wechat.exporter import verified_files

        verified_files(game)
    if platform in ("windows_x86_64", "linux_x86_64"):
        windows = platform.startswith("windows")
        names = [
            game.product + (".exe" if windows else ".x86_64"),
            game.product + ".pck",
            "game.dll" if windows else "libgame.so",
        ]
        for name in names:
            yield name, folder / name
    else:
        if not (folder / "lin.wasm").is_file():
            raise ValueError("Missing Web output at " + str(folder))
        for file in sorted(folder.rglob("*")):
            if file.is_file():
                yield file.relative_to(folder).as_posix(), file
    # Keep notices outside the miniature game's import directory.
    if platform != "wechat_wasm32":
        yield "notices/lin.txt", LIN.parents[1] / "LICENSE"
        copyright_file = OUT / "templates/compact_2d/godot_copyright.txt"
        if copyright_file.is_file():
            yield "notices/godot.txt", copyright_file
        fonts = game.godot / "fonts/ofl.txt"
        if fonts.is_file():
            yield "notices/ofl.txt", fonts
        yield "notices/third_party.md", ROOT / "docs/third_party.md"


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("game", nargs="?")
    cli.add_argument(
        "-p",
        "--platform",
        choices=["windows_x86_64", "linux_x86_64", "web_wasm32", "web_2d_wasm32", "wechat_wasm32"],
        default="windows_x86_64",
    )
    args = cli.parse_args()
    if args.game:
        game = Game(args.game)
        archive(game.id + "_" + args.platform, playable(game, args.platform))
    else:
        archive("lin_game_" + LIN_VERSION.replace(".", "_"), sources())


if __name__ == "__main__":
    main()
