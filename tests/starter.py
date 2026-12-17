"""Exercise the same create, build and run paths as a new user, in isolation."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from tests.platforms.desktop import native
from tools import project
from tools.build.pipeline import windows


def verify_new_game(create):
    work = project.OUT / "games"
    work.mkdir(parents=True, exist_ok=True)
    name = "port_check"
    with TemporaryDirectory(prefix="starter_", dir=work) as folder:
        root = Path(folder)
        with patch.object(project, "GAMES", root / "games"):
            create(name)
            game = project.Game(name)
            game.output = root / "products" / name
            game.key_dir = root / "keys" / name
            if (
                game.product != name
                or game.title != name
                or game.android_id != "org.godotengine.lin." + name
                or (game.path / "upstream.json").exists()
            ):
                raise ValueError("The starter must produce a new, independent game")
            for invalid, expected in [
                (name, FileExistsError),
                ("../outside", ValueError),
                ("two__words", ValueError),
                ("UpperCase", ValueError),
            ]:
                try:
                    create(invalid)
                except expected:
                    continue
                raise AssertionError("Invalid or duplicate name accepted: " + invalid)
            windows(game)
            native(game)
    print("PASS starter created, built and played in isolation. Existing games preserved.")
