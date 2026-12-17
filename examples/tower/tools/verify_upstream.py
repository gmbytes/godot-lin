"""Compare eight wave boundaries in the upstream simulator and all completed Godot logs."""

import io
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

if __name__ == "__main__" and not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from tools.build.pipeline import LIN, sdk
from tools.build.upstream import upstream
from tools.project import LIN_VERSION, Game


def verify():
    game = Game("tower")
    sdk()
    repo, pin = upstream(game)
    data = subprocess.check_output(
        ["git", "-C", repo, "archive", "--format=zip", pin["commit"], "--", "lin.toml", "rules", "src"]
    )
    with tempfile.TemporaryDirectory(dir=game.output) as temp:
        zipfile.ZipFile(io.BytesIO(data)).extractall(temp)
        subprocess.run(
            [LIN, "build", "--no-cache", "--hot-update", "-o", "simulator.exe"], cwd=temp, check=True
        )
        run = subprocess.check_output([Path(temp) / "simulator.exe", "--simulate"], cwd=temp, timeout=65)
    expected = []
    for item in re.findall(rb"wave (\d+) life=(\d+) coins=(\d+) kills=(\d+) leaks=(\d+) tick=(\d+)", run):
        wave, life, coins, kills, leaks, tick = map(int, item)
        expected.append([wave, tick, life, coins, kills, leaks])
    if len(expected) != 8:
        raise RuntimeError(run[-500:])
    matches = {}
    paths = [
        "windows_x86_64/native_test.log",
        "windows_x86_64/packaged.log",
        "linux_x86_64/packaged.log",
        "android_x86_64/ldplayer/smoke.log",
        "android_aarch64/ldplayer/smoke.log",
        "web_wasm32/web_test.log",
        "web_2d_wasm32/web_test.log",
        "wechat_wasm32/web_test.log",
        "preset_probe/windows_x86_64/preset.log",
    ]
    for name in paths:
        file = game.output / name
        if not file.exists():
            continue
        data = file.read_text(encoding="utf8", errors="replace")
        records = [
            list(map(int, row)) for row in re.findall(r"TOWER_WAVE (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)", data)
        ]
        count = data.count("TOWER_RESULT PASS")
        if count == 0 or records != expected * count:
            raise RuntimeError(f"Wave mismatch in {name}")
        matches[name] = count
    if not matches:
        raise RuntimeError("Missing test logs")
    report = {
        "lin": LIN_VERSION,
        "tower": pin["commit"],
        "order": ["wave", "tick", "life", "coins", "kills", "leaks"],
        "waves": expected,
        "matching_runs": matches,
    }
    (game.output / "upstream_comparison.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(
        "PASS Tower on Lin",
        LIN_VERSION,
        "matched all 8 waves across",
        sum(matches.values()),
        "runs:",
        expected[-1],
    )


if __name__ == "__main__":
    verify()
