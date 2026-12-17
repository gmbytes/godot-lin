"""Matched Godot 4.8 release controls, same templates and host, no Lin or game framework."""

import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

from tests.empty_sizes import HERE, ID, put, run_targets
from tools import project
from tools.build.pipeline import import_project
from tools.exporters import android
from tools.exporters.templates import template
from tools.exporters.web import configure_2d, index_page
from tools.exporters.wechat.adapter import adapt
from tools.exporters.wechat.template import ENGINE_CACHE, SOURCE, plugin
from tools.project import PLATFORMS, Game


def export(key):
    g = Game(ID)
    base = HERE / "bare" / key
    base.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        tmp = Path(tmp)
        src = tmp / "project"
        dest = tmp / "fixed"
        dest.mkdir()
        put(src, "project.godot", (g.godot / "project.godot").read_text(encoding="utf8"))
        put(src, "main.tscn", '[gd_scene format=3]\n\n[node name="Main" type="Node"]')

        def launch(cmd):
            with (base / "export.log").open("wb") as log:
                subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT, check=True, timeout=180)
            msg = (base / "export.log").read_text(encoding="utf8", errors="replace")
            # Both controls intentionally omit custom game art and retain the APK template launcher.
            errors = [
                s
                for s in msg.splitlines()
                if "ERROR:" in s
                and not (key.startswith("android") and s.startswith("ERROR: No project icon specified."))
            ]
            if errors:
                raise RuntimeError(str(errors[:3]))

        engine = [project.ENGINE, "--headless", "--path", src]
        if key in ("windows", "linux"):
            win = key == "windows"
            tpl = template("windows_release_x86_64.exe" if win else "linux_release.x86_64")
            preset = "Windows Desktop" if win else "Linux"
            cfg = (PLATFORMS / "desktop/export_presets.cfg").read_text()
            put(
                src, "export_presets.cfg", cfg.replace("@NAME@", preset).replace("@TEMPLATE@", tpl.as_posix())
            )
            import_project(src, base / "import.log")
            exe = dest / (ID + (".exe" if win else ".x86_64"))
            launch(engine + ["--export-release", preset, exe])
            assert exe.read_bytes() == tpl.read_bytes() and exe.with_suffix(".pck").is_file()
        elif key in ("android-arm64", "android"):
            arm = key == "android-arm64"
            abi = "arm64-v8a" if arm else "x86_64"
            cfg = (PLATFORMS / "android/export_presets.cfg").read_text()
            cfg = cfg.replace("@TEMPLATE@", template("android_release.apk").as_posix())
            cfg = cfg.replace("@ARM@", str(arm).lower()).replace("@X64@", str(not arm).lower())
            put(src, "export_presets.cfg", cfg.replace("@PACKAGE@", g.android_id).replace("@TITLE@", g.title))
            put(
                src,
                "project.godot",
                (src / "project.godot")
                .read_text(encoding="utf8")
                .replace('rendering_method.mobile="gl_compatibility"', 'rendering_method.mobile="mobile"'),
            )
            apk = tmp / "unsigned.apk"
            final = dest / (ID + "_" + abi.replace("-", "_") + ".apk")
            launch([android.editor(), "--headless", "--path", src, "--export-release", "Android", apk])
            signer = [android.JAVA / "bin/java.exe", "-jar", android.TOOLS / "lib/apksigner.jar"]
            subprocess.run(
                signer
                + ["sign", "--ks", project.ANDROID_KEY, "--ks-pass", "pass:android", "--out", final, apk],
                check=True,
            )
            subprocess.run(signer + ["verify", final], check=True)
            with ZipFile(final) as z:
                assert {n.split("/")[1] for n in z.namelist() if n.startswith("lib/")} == {abi}
                assert not any("libgame" in n for n in z.namelist())
        elif key in ("web", "web-2d"):
            compact = key == "web-2d"
            if compact:
                configure_2d(src)
            tpl = ENGINE_CACHE / "godot.zip" if compact else template("web_nothreads_release.zip")
            with ZipFile(tpl) as z:
                for name in z.namelist():
                    if name.endswith((".js", ".wasm")) and "/" not in name:
                        (dest / name).write_bytes(z.read(name))
            page = index_page(g).replace('<script src="lin_host.js"></script>\n', "")
            page = (
                page[: page.index("        const decoder =")]
                + page[page.index("        await Promise.all(") :]
            )
            page = page.replace(",loadLin()", "")
            assert "lin.wasm" not in page and "loadLin" not in page and "LinGame" not in page
            (dest / "index.html").write_text(page, encoding="utf8")
            shutil.copyfile(PLATFORMS / "web/export_presets.cfg", src / "export_presets.cfg")
            import_project(src, base / "import.log")
            launch(engine + ["--export-pack", "Web", dest / "game.pck"])
        elif key == "wechat":
            configure_2d(src)
            addon = src / "addons/godot_mini_game"
            shutil.copytree(plugin(), addon, ignore=shutil.ignore_patterns("engine", ".godot", "*.uid"))
            shutil.copytree(ENGINE_CACHE / "bundle", addon / "engine")
            adapt(addon)
            cfg = (PLATFORMS / "web/export_presets.cfg").read_text()
            put(
                src,
                "export_presets.cfg",
                cfg.replace('exclude_filter=""', 'exclude_filter="addons/godot_mini_game/*"'),
            )
            import_project(src, base / "import.log")
            launch(
                engine
                + ["--script", SOURCE / "export.gd", "--", dest.as_posix(), "touristappid", "landscape"]
            )
            assert "MINI_EXPORT_OK" in (base / "export.log").read_text(encoding="utf8")
            assert (dest / "engine/godot.zip").is_file()
        else:
            raise ValueError(key)
        fixed = base / "fixed"
        if fixed.exists():
            if fixed.is_symlink() or fixed.resolve() != fixed or not (base / "built.txt").is_file():
                raise ValueError(fixed)
            fixed.rename(tmp / "previous")
        dest.rename(fixed)
        put(base, "built.txt", "Godot 4.8 release without Lin " + key)


if __name__ == "__main__":
    run_targets(export, ("windows", "linux", "android-arm64", "android", "web", "web-2d", "wechat"))
