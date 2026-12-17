"""Compare an empty Godot node with the same target running the Lin framework."""

import os
import sys
import traceback
from contextlib import contextmanager
from unittest.mock import patch

from tools import project

HERE = project.OUT / "empty_sizes"
ID = "empty_probe"


@contextmanager
def isolated_game():
    if project.game_path(ID).exists():
        raise ValueError("The measurement ID is in use by a game")
    with patch.object(project, "GAMES", HERE / "authored"), patch.dict(os.environ):
        os.environ.pop("LIN_GAME_WECHAT_APPID", None)
        yield


def run_targets(build, targets):
    selected = sys.argv[1:] or list(targets)
    if any(name not in targets for name in selected):
        raise SystemExit("Choose from " + ", ".join(targets))
    failed = []
    with isolated_game():
        for name in selected:
            print("BUILD", name, flush=True)
            try:
                build(name)
                print("OK", name, flush=True)
            except Exception:
                traceback.print_exc()
                failed.append(name)
    if failed:
        raise SystemExit("FAILED " + str(failed))


def put(root, file, text):
    path = root / file
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.strip() + "\n", encoding="utf8")
