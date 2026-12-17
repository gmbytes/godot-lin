"""Launch the game first, then publish new code, data, a bad file and a rollback to that same process."""

import copy
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from tools.project import ENGINE, ROOT, WINDOWS
from tools.release.catalog import digest
from tools.release.patch import patch


def wait_for(path, process):
    deadline = time.monotonic() + 35
    while not path.exists():
        if time.monotonic() > deadline or process.poll() is not None:
            raise RuntimeError(f"Game stopped or could not complete: {path.name}")
        time.sleep(0.05)


def live(game):
    from tests.runtime.negative import incompatible

    incompatible(game)
    if game.versions[:3] != [0, 1, 2]:
        raise ValueError("This integration test uses versions 0, 1, 2")
    baseline = game.target(WINDOWS)
    dll = game.godot / "addons/godot_lin/bin/game.dll"
    before = digest(dll)
    logfile = baseline / "live_test.log"
    with tempfile.TemporaryDirectory(dir=game.output) as tmp:
        fixture = copy.copy(game)
        fixture.output = Path(tmp) / "out"
        fixture.path = Path(tmp) / "sources"
        root = fixture.target(WINDOWS)
        root.mkdir(parents=True)
        for entry in ("fixed", "hot", "resources"):
            shutil.copytree(game.path / entry, fixture.path / entry)
        if (game.path / "upstream.json").is_file():
            shutil.copyfile(game.path / "upstream.json", fixture.path / "upstream.json")
        fixture.key_dir = Path(tmp) / "keys"
        shutil.copytree(game.key_dir, fixture.key_dir)
        for name in ("game.linmeta", "game.dll", "identity.json", "public.txt", "fixed.sha256"):
            shutil.copyfile(baseline / name, root / name)
        spec_file = game.path / "tests/live.json"
        spec = json.loads(spec_file.read_bytes()) if spec_file.is_file() else {}
        (root / "probe.json").write_text(json.dumps(spec))
        with logfile.open("w", encoding="utf8") as log:
            proc = subprocess.Popen(
                [
                    ENGINE,
                    "--headless",
                    "--path",
                    game.godot,
                    "--script",
                    ROOT / "tests/runtime/live.gd",
                    "--",
                    "--service-suite",
                    root.as_posix(),
                ],
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            try:
                wait_for(root / "done0", proc)
                if spec:
                    code = fixture.path / spec["file"]
                    if not code.resolve().is_relative_to((fixture.path / "hot").resolve()):
                        raise ValueError("Bad fixture")
                    src = code.read_text(encoding="utf8")
                    if spec["old"] not in src:
                        raise ValueError("Update the probe to match the demo")
                    code.write_text(src.replace(spec["old"], spec["new"]), encoding="utf8")
                for i in range(1, 6):
                    if i <= 2:
                        patch(fixture, WINDOWS, i)
                    if i == 3:
                        config = fixture.path / "resources/config" / (game.profiles[2]["data"] + ".json")
                        obj = json.loads(config.read_bytes())
                        obj["resource_probe"] = 23
                        config.write_text(json.dumps(obj), encoding="utf8")
                        patch(fixture, WINDOWS, 2, True)
                    if i == 4:
                        dest = patch(fixture, WINDOWS, 1, True)
                        asset = dest / "resources/config" / (game.profiles[1]["data"] + ".json")
                        original = asset.read_bytes()
                        asset.write_text("{}")
                    if i == 5:
                        asset.write_bytes(original)
                        dest = patch(fixture, WINDOWS, 0)
                    (root / f"step{i}").touch()
                    wait_for(root / f"done{i}", proc)
                proc.wait(15)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait(10)
    text = logfile.read_text(encoding="utf8", errors="replace")
    print(text)
    if (
        proc.returncode
        or "LIVE_RESULT PASS" not in text
        or "ERROR:" in text
        or text.count("LIN_PATCH ") != 2
        or digest(dll) != before
        or text.count("LIN_EXIT") != 1
    ):
        raise RuntimeError("Live release validation failed")
