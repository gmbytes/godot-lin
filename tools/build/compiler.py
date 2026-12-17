"""Apply target-specific changes only to a disposable copy of the pinned Lin compiler."""

import hashlib
import io
import subprocess
import tempfile
import zipfile

from tools.build.pipeline import LIN, sdk
from tools.dependencies import repository
from tools.project import CACHE, DEPENDENCIES, LIN_VERSION, PLATFORMS

COMMIT = DEPENDENCIES["lin"]["commit"]


def apply_patch(snapshot, patch):
    # Git can silently skip paths in a diff when it discovers the outer checkout.
    subprocess.run(["git", "init", "-q"], cwd=snapshot, check=True)
    subprocess.run(["git", "apply", "--whitespace=nowarn", patch], cwd=snapshot, check=True)


def elf_compiler():
    return patched_compiler("elf")


def patched_compiler(variant):
    sdk()
    folder = {"apple": "apple", "elf": "native"}[variant]
    patch = PLATFORMS / folder / ("lin_" + LIN_VERSION.replace(".", "_") + "_" + variant + ".patch")
    compiler = LIN.with_name(f"lin_{variant}.exe")
    fingerprint = hashlib.sha256(b"isolated-git-v1\0" + patch.read_bytes() + COMMIT.encode()).hexdigest()
    stamp = CACHE / f"{variant}_compiler_011.sha256"
    if compiler.exists() and stamp.exists() and stamp.read_text() == fingerprint:
        return compiler
    repo = repository("lin_011", DEPENDENCIES["lin"])
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        snapshot = subprocess.check_output(["git", "-C", repo, "archive", "--format=zip", COMMIT])
        zipfile.ZipFile(io.BytesIO(snapshot)).extractall(tmp)
        apply_patch(tmp, patch)
        subprocess.run([LIN, "build", "compiler", "-o", compiler], cwd=tmp, check=True)
    stamp.write_text(fingerprint)
    return compiler
