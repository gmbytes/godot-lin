"""Install pinned local tools without committing SDKs or nested repositories."""

import hashlib
import re
import shutil
import subprocess
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

from tools.project import DEPENDENCIES, DOWNLOADS, ENGINE, LIN_VERSION, NAME, SOURCES


def file_hash(path, algorithm="sha256"):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def download(url, expected, algorithm="sha256"):
    """Keep a failed transfer out of the shared cache."""
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    archive = DOWNLOADS / url.rsplit("/", 1)[1]
    if archive.is_file():
        if file_hash(archive, algorithm) != expected:
            raise RuntimeError(f"Unexpected checksum in {archive}")
        return archive
    with TemporaryDirectory(dir=DOWNLOADS) as temp:
        partial = Path(temp) / archive.name
        subprocess.run(["curl.exe", "-fsSL", "--retry", "2", "-o", partial, url], check=True)
        if file_hash(partial, algorithm) != expected:
            raise RuntimeError(f"Unexpected checksum for {archive.name}")
        partial.replace(archive)
    return archive


def godot():
    spec = DEPENDENCIES["godot"]
    required = spec["windows_sha256"]
    folder = ENGINE.parent
    folder.mkdir(parents=True, exist_ok=True)
    missing = []
    for name, expected in required.items():
        path = folder / name
        if not path.exists():
            missing.append(name)
        elif file_hash(path) != expected:
            raise RuntimeError(f"Unexpected Godot binary. Preserving {path}")
    if missing:
        archive = download(spec["windows_url"], spec["windows_sha512"], "sha512")
        with zipfile.ZipFile(archive) as bundle, TemporaryDirectory(dir=folder) as temp:
            for name in missing:
                path = Path(temp) / name
                with bundle.open(name) as source, path.open("xb") as dest:
                    shutil.copyfileobj(source, dest)
                if file_hash(path) != required[name]:
                    raise RuntimeError("Unexpected Godot executable: " + name)
            for name in missing:
                (Path(temp) / name).rename(folder / name)
    version = subprocess.check_output([ENGINE, "--version"], text=True).strip()
    if spec["commit"][:9] not in version:
        raise RuntimeError(f"Unexpected Godot version {version}")
    print("Godot", version, folder)


def repository(name, pin):
    """Use only the requested revision. Never reset an existing developer checkout."""
    url = pin["repository"]
    commit = pin["commit"]
    if (
        not NAME.fullmatch(name)
        or not re.fullmatch(r"[0-9a-f]{40}", commit)
        or not url.startswith("https://")
    ):
        raise ValueError("Expected a pinned HTTPS dependency")
    path = SOURCES / name
    if not path.exists():
        SOURCES.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=SOURCES) as temp:
            repo = Path(temp) / "repository"
            subprocess.run(["git", "init", "-q", repo], check=True)
            subprocess.run(["git", "-C", repo, "remote", "add", "origin", url], check=True)
            subprocess.run(["git", "-C", repo, "fetch", "--depth=1", "origin", commit], check=True)
            subprocess.run(["git", "-C", repo, "checkout", "-q", "--detach", commit], check=True)
            repo.rename(path)
    if not (path / ".git").exists() or path.resolve() != path.absolute():
        raise ValueError(f"Unexpected dependency folder: {path}")
    subprocess.run(["git", "-C", path, "cat-file", "-e", commit + "^{commit}"], check=True)
    return path


def setup(game=None):
    from tools.build.pipeline import sdk
    from tools.build.upstream import upstream

    godot()
    sdk()
    print("Lin", LIN_VERSION)
    if game:
        source = upstream(game)
        if source:
            repo, pin = source
            print("Upstream", repo, pin["commit"])
