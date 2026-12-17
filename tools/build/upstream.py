"""Optional pinned external Lin modules. A self-contained game needs no Git repository."""

import io
import json
import subprocess
import zipfile
from pathlib import PurePosixPath

from tools.dependencies import repository
from tools.project import DEPENDENCIES


def upstream(game):
    descriptor = game.path / "upstream.json"
    if not descriptor.exists():
        return None
    pin = json.loads(descriptor.read_bytes())
    if "dependency" in pin:
        source = DEPENDENCIES[pin["dependency"]]
        pin.update(repository=source["repository"], commit=source["commit"])
    return repository(game.id, pin), pin


def vendor(game, source, modules):
    dependency = upstream(game)
    if not dependency:
        return
    repo, pin = dependency
    archive = subprocess.check_output(
        ["git", "-C", repo, "archive", "--format=zip", pin["commit"], "--", *pin["modules"], *pin["files"]]
    )
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        for name in z.namelist():
            if name.endswith(("/", "_test.lin")):
                continue
            if name in pin["files"]:
                dest = modules / PurePosixPath(pin["files"][name])
                root = modules
            elif name.startswith("src/") and name.endswith(".lin"):
                dest = source / PurePosixPath(name)
                root = source
            else:
                continue
            if not dest.resolve().is_relative_to(root.resolve()) or dest.exists():
                raise ValueError("Unsafe or conflicting upstream file: " + name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(z.read(name))
