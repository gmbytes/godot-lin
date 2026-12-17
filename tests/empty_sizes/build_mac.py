"""Measure only. Export unsigned ARM64 Mac application bundles on Windows into isolated ZIPs."""

import hashlib
import shutil
import struct
import subprocess
import tempfile
import zipfile

from tests.empty_sizes import HERE, ID, isolated_game, put
from tools import project
from tools.build.pipeline import import_project
from tools.project import PLATFORMS, Game


def build():
    g = Game(ID)
    template = project.TEMPLATES / "macos.zip"
    assert (
        hashlib.sha256(template.read_bytes()).hexdigest()
        == "f96640cbbf5c126cd32f021459a08635e184aa04a7d98aabf10cbaec97946197"
    )
    for key in ("lin", "bare"):
        base = HERE / "macos" / key
        base.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(dir=base) as tmp:
            tmp = type(base)(tmp)
            src = tmp / "project"
            if key == "lin":
                shutil.copytree(g.target("aarch64-macos") / "project", src)
                plugin = src / "addons/godot_lin"
                with (plugin / "game.gdextension").open("a", encoding="utf8") as f:
                    f.write('\nwindows.x86_64 = "res://addons/godot_lin/bin/game.dll"\n')
                shutil.copyfile(g.target("x86_64-windows") / "game.dll", plugin / "bin/game.dll")
            else:
                put(src, "project.godot", (g.godot / "project.godot").read_text(encoding="utf8"))
                put(src, "main.tscn", '[gd_scene format=3]\n\n[node name="Main" type="Node"]')
            cfg = (PLATFORMS / "desktop/export_presets.cfg").read_text().split("[preset.0.options]")[0]
            cfg = (
                cfg.replace("@NAME@", "macOS")
                + f'''
[preset.0.options]
custom_template/release="{template.as_posix()}"
custom_template/debug="{template.as_posix()}"
binary_format/architecture="arm64"
application/bundle_identifier="org.godotengine.lin.emptyprobe"
codesign/codesign=0
notarization/notarization=0
debug/export_console_wrapper=0
'''
            )
            put(src, "export_presets.cfg", cfg)
            import_project(src, base / "import.log")
            path = tmp / (ID + ".zip")
            with (base / "export.log").open("wb") as f:
                res = subprocess.run(
                    [project.ENGINE, "--headless", "--path", src, "--export-release", "macOS", path],
                    stdout=f,
                    stderr=subprocess.STDOUT,
                    timeout=150,
                )
            msg = (base / "export.log").read_text(encoding="utf8", errors="replace")
            if res.returncode or "ERROR:" in msg:
                print(msg[-1250:])
                raise ValueError(key)
            with zipfile.ZipFile(path) as z:
                assert z.testzip() is None
                files = [p for p in z.namelist() if not p.endswith("/")]
                exe = next(p for p in files if "/Contents/MacOS/" in p and p.endswith("/" + ID))
                magic, arch = struct.unpack_from("<II", z.read(exe))
                assert magic == 0xFEEDFACF and arch == 0x0100000C
                assert not any(p.endswith(".dll") for p in files)
                if key == "lin":
                    lib = next(p for p in files if p.endswith("/libgame.dylib"))
                    assert z.read(lib) == (g.target("aarch64-macos") / "libgame.dylib").read_bytes()
                    pack = next(p for p in files if p.endswith(".pck"))
                    assert (g.target("aarch64-macos") / "identity.json").read_bytes() in z.read(pack)
                assert any(p.endswith("/libgame.dylib") for p in files) == (key == "lin")
                print(key, len(files), sum(i.file_size for i in z.infolist()), path.stat().st_size, exe)
            path.replace(base / path.name)


if __name__ == "__main__":
    with isolated_game():
        build()
