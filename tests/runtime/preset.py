"""Exercise Apple's fixed-rule native path in a separate Windows Godot project."""

import copy
import subprocess

from tools.build.pipeline import LIN, bundle, import_project, materialize, stage
from tools.project import ENGINE, WINDOWS
from tools.release.catalog import sign


def probe(game, platform):
    test_game = copy.copy(game)
    test_game.output = game.output / "preset_probe"
    work, versions = stage(test_game, WINDOWS, "native", preset=True)
    records = bundle(work, versions)
    subprocess.run(
        [LIN, "build", "--no-cache", "--target", WINDOWS, "--shared", "-o", "../game.dll"],
        cwd=work,
        check=True,
    )
    library = work.parent / "game.dll"
    sign(test_game, WINDOWS, library, records, preset=True)
    folder = materialize(test_game, WINDOWS, library)
    import_project(folder, work.parent / "import.log")
    result = subprocess.run(
        [ENGINE, "--headless", "--path", folder, "--quit-after", "180", "--", "--smoke"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf8",
        errors="replace",
        timeout=85,
    )
    output = result.stdout
    (work.parent / "preset.log").write_text(output, encoding="utf8")
    if (
        result.returncode
        or "LIN_HANDLES 0" not in output
        or "_RESULT PASS" not in output
        or "mode=preset" not in output
        or "code=false" not in output
        or any(s in output for s in ("LIN_PATCH", "ERROR:", "CHECK_FAILED"))
        or list(folder.rglob("*.lbc"))
    ):
        raise RuntimeError(output[-1700:])
    print("PASS Windows native preset policy, no LBC")
    print(next(line for line in output.splitlines() if "_RESULT PASS" in line))
