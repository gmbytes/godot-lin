"""Compile intentionally incompatible rules in a temporary tree. Never alter the game."""

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from tools.build.pipeline import LIN
from tools.project import LIN_VERSION, WINDOWS


def incompatible(game):
    fixture = game.path / "tests/incompatible.json"
    if not fixture.is_file():
        return
    target = game.target(WINDOWS)
    with tempfile.TemporaryDirectory(dir=target) as tmp:
        work = Path(tmp)
        shutil.copytree(target / "source", work, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".lin"))
        for path, (old, new) in json.loads(fixture.read_bytes()).items():
            source = (work / path).resolve()
            if not source.is_relative_to(work.resolve()) or source.suffix != ".lin":
                raise ValueError("Invalid negative-test fixture")
            data = source.read_text(encoding="utf8")
            if data.count(old) != 1:
                raise ValueError("Update incompatible.json for " + path)
            source.write_text(data.replace(old, new), encoding="utf8")
        result = subprocess.run(
            [LIN, "patch", "--baseline", target / "game.linmeta", "--patch-id", "9", "-o", "bad.lbc"],
            cwd=work,
            text=True,
            encoding="utf8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=60,
        )
        if result.returncode == 0 or "signature changed" not in result.stdout or (work / "bad.lbc").exists():
            raise RuntimeError("An incompatible patch must fail ABI validation: " + result.stdout[-750:])
        print(f"PASS Lin {LIN_VERSION} rejected the incompatible signature, no patch emitted")
        (target / "incompatible.log").write_text(result.stdout, encoding="utf8")
