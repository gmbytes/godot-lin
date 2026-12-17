"""Maintain one local WeChat IDE project per game, separate from release packages."""

import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from tools import project
from tools.exporters.wechat.exporter import fingerprints, verified_files

SETTINGS = {"project.config.json", "project.private.config.json"}


def generated(files):
    return {name: sha for name, sha in files.items() if name not in SETTINGS}


def local_path(path):
    """Never follow a link out of the managed IDE workspace."""
    if (
        not path.is_relative_to(project.OUT / "devtools")
        or path.absolute() != path.resolve()
        or path.is_symlink()
        or path.is_junction()
    ):
        raise ValueError(f"Unsafe WeChat project path: {path}")
    return path


def sync(game):
    """Refresh verified game files and preserve both local IDE settings byte-for-byte."""
    files = verified_files(game)
    source = game.output / project.WECHAT_TARGET / "packages/fixed"
    root = local_path(project.WECHAT_PROJECTS)
    dest = local_path(root / game.id)
    metadata = local_path(root / ".state" / (game.id + ".json"))
    metadata.parent.mkdir(parents=True, exist_ok=True)
    before = None
    if dest.exists():
        if not metadata.is_file():
            raise ValueError(f"Unmanaged project. Move it aside before previewing: {dest}")
        before = fingerprints(dest)
        state = json.loads(metadata.read_bytes())
        if state.get("game") != game.id or state.get("files") != generated(before):
            raise ValueError(f"Local files changed outside the two IDE settings. Back them up first: {dest}")
        if generated(before) == generated(files) and SETTINGS.issubset(before):
            return dest

    with TemporaryDirectory(prefix=".sync_", dir=root) as temp:
        staged = local_path(Path(temp) / "project")
        shutil.copytree(source, staged)
        if fingerprints(staged) != files:
            raise RuntimeError("WeChat export changed while copying. Retry after export finishes.")
        if before is not None:
            for name in SETTINGS.intersection(before):
                shutil.copy2(dest / name, staged / name)
        record = Path(temp) / "state.json"
        record.write_text(json.dumps({"game": game.id, "files": generated(files)}, indent=2), encoding="utf8")

        # Keep the previous folder outside temp until the new project and state both exist.
        previous = local_path(metadata.with_suffix(".previous"))
        if previous.exists():
            raise RuntimeError(f"A previous sync needs recovery. Check {previous}")
        if before is not None:
            if fingerprints(dest) != before:
                raise RuntimeError("IDE files changed during sync. Retry when the IDE is idle.")
            dest.rename(previous)
        try:
            staged.rename(dest)
            try:
                record.replace(metadata)
            except OSError:
                dest.rename(staged)
                raise
        except OSError:
            if before is not None and not dest.exists():
                previous.rename(dest)
            raise
        if before is not None:
            if fingerprints(previous) != before:
                raise RuntimeError(f"IDE files changed during sync. Previous project saved at {previous}")
            local_path(previous).rename(Path(temp) / "old")
    return dest
