"""Offline, side-loadable test APK. Never signs with the user's release credentials."""

import os
import shutil
import subprocess
import zipfile
from pathlib import Path

from tools.build.pipeline import prepare_export
from tools.exporters.templates import template
from tools.project import ANDROID_KEY, ENGINE, PLATFORMS, TOOLCHAINS

JAVA = Path(os.getenv("LIN_GAME_JAVA", "C:/Program Files/JetBrains/JetBrains Rider 2025.2.0.1/jbr"))
SDK = Path(os.getenv("LIN_GAME_SDK", str(TOOLCHAINS / "android_sdk")))
TOOLS = SDK / "build-tools" / os.getenv("LIN_GAME_BUILD_TOOLS", "36.1.0")


def editor():
    folder = TOOLCHAINS / "android_editor"
    folder.mkdir(parents=True, exist_ok=True)
    tool = folder / "godot.exe"
    if not tool.exists():
        shutil.copyfile(ENGINE.with_name(ENGINE.name.replace("_console", "")), tool)
    (folder / "_sc_").touch()
    data = folder / "editor_data"
    data.mkdir(exist_ok=True)
    (data / "editor_settings-4.8.tres").write_text(
        '[gd_resource type="EditorSettings" format=3]\n\n[resource]\n'
        f'export/android/android_sdk_path = "{SDK.as_posix()}"\n'
        f'export/android/java_sdk_path = "{JAVA.as_posix()}"\n',
        encoding="utf8",
    )
    return tool


def build_android(game, target, smoke=False, project=None):
    if target not in ("x86_64-android", "aarch64-android"):
        raise ValueError(target)
    if project is None:
        project = prepare_export(game, target)
    # The mobile renderer avoids the emulator's GLES camera-feed shader issue.
    settings = project / "project.godot"
    settings.write_text(
        settings.read_text().replace(
            'rendering_method.mobile="gl_compatibility"', 'rendering_method.mobile="mobile"'
        )
    )
    flag = project / "tests/auto.txt"
    if smoke:
        flag.parent.mkdir(exist_ok=True)
        flag.write_text("smoke")
    elif flag.is_file():
        flag.unlink()
    arch = target.split("-")[0]
    cpu = "x86_64" if arch == "x86_64" else "arm64-v8a"
    cfg = (PLATFORMS / "android/export_presets.cfg").read_text()
    tpl = template("android_release.apk")
    cfg = (
        cfg.replace("@TEMPLATE@", tpl.as_posix())
        .replace("@ARM@", str(arch == "aarch64").lower())
        .replace("@X64@", str(arch == "x86_64").lower())
    )
    cfg = cfg.replace("@PACKAGE@", game.android_id + (".smoke" if smoke else ""))
    cfg = cfg.replace("@TITLE@", game.title + (" Test" if smoke else ""))
    if (game.path / "game.json").is_file() and getattr(game, "internet", False):
        cfg = cfg.replace("permissions/internet=false", "permissions/internet=true")
    (project / "export_presets.cfg").write_text(cfg, encoding="utf8")
    apk = project.parent / "unsigned.apk"
    suffix = "_smoke" if smoke else ""
    final = game.packages(target) / "fixed" / f"{game.product}_{cpu.replace('-', '_')}{suffix}.apk"
    final.parent.mkdir(parents=True, exist_ok=True)
    editor_path = editor()
    with (project.parent / "export.log").open("w", encoding="utf8") as log:
        subprocess.run(
            [editor_path, "--headless", "--path", project, "--export-release", "Android", apk],
            check=True,
            stdout=log,
            stderr=subprocess.STDOUT,
            timeout=120,
        )
    ks = ANDROID_KEY
    ks.parent.mkdir(parents=True, exist_ok=True)
    if not ks.exists():
        subprocess.run(
            [
                JAVA / "bin/keytool.exe",
                "-genkeypair",
                "-keyalg",
                "RSA",
                "-keysize",
                "2048",
                "-keystore",
                ks,
                "-alias",
                "local-test",
                "-dname",
                "CN=Lin Framework Local Test",
                "-keypass",
                "android",
                "-storepass",
                "android",
                "-validity",
                "10000",
            ],
            check=True,
        )
    signer = [JAVA / "bin/java.exe", "-jar", TOOLS / "lib/apksigner.jar"]
    subprocess.run(
        signer + ["sign", "--ks", ks, "--ks-pass", "pass:android", "--out", final, apk], check=True
    )
    subprocess.run(signer + ["verify", final], check=True)
    with zipfile.ZipFile(final) as z:
        if not any(n.startswith("lib/" + cpu + "/") and "libgame" in n for n in z.namelist()):
            raise RuntimeError("missing Android extension")
        if any(n.endswith(".dll") for n in z.namelist()):
            raise RuntimeError("desktop library was included in the APK")
    print(final)
    return final
