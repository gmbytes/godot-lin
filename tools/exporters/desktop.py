"""Export a ready-to-run Windows or Linux PC directory from the selected game."""

import subprocess

from tools.build.pipeline import import_project, prepare_export
from tools.exporters.templates import template
from tools.project import ENGINE, PLATFORMS, WINDOWS, clean_build


def desktop(game, target):
    if target not in (WINDOWS, "x86_64-linux"):
        raise ValueError(target)
    win = target == WINDOWS
    project = prepare_export(game, target)
    dest = clean_build(game.packages(target) / "fixed")
    tpl = template("windows_release_x86_64.exe" if win else "linux_release.x86_64")
    name = "Windows Desktop" if win else "Linux"
    preset = (PLATFORMS / "desktop/export_presets.cfg").read_text()
    (project / "export_presets.cfg").write_text(
        preset.replace("@NAME@", name).replace("@TEMPLATE@", tpl.as_posix())
    )
    import_project(project, project.parent / "import.log")
    exe = dest / (game.product + (".exe" if win else ".x86_64"))
    with (project.parent / "export.log").open("w") as log:
        subprocess.run(
            [ENGINE, "--headless", "--path", project, "--export-release", name, exe],
            check=True,
            stdout=log,
            stderr=subprocess.STDOUT,
            timeout=120,
        )
    for name in (exe, exe.with_suffix(".pck"), dest / ("game.dll" if win else "libgame.so")):
        if not name.is_file():
            raise RuntimeError(f"Missing {name}")
    if not win and (dest / "game.dll").exists():
        raise RuntimeError("Host library in Linux package")
    print(exe)
    return exe
