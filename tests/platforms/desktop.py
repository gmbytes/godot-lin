"""Black-box smoke tests for authoring and packaged desktop builds."""

import hashlib
import os
import subprocess

from tools.project import ENGINE, WINDOWS


def check(game, target, text):
    if (
        f"LIN_GAME_READY game={game.id} target={target} mode=lbc" not in text
        or "_RESULT PASS" not in text
        or "code=true" not in text
        or any(error in text for error in ("ERROR:", "CHECK_FAILED", "WARNING:", "_RESULT FAIL"))
    ):
        raise RuntimeError(text[-3000:])
    return next(line for line in text.splitlines() if "_RESULT PASS" in line)


def native(game, count=1):
    library = game.godot / "addons/godot_lin/bin/game.dll"
    original = hashlib.sha256(library.read_bytes()).hexdigest()
    logs = []
    for _ in range(count):
        run = subprocess.run(
            [ENGINE, "--headless", "--path", game.godot, "--quit-after", "120", "--", "--smoke"],
            timeout=90,
            encoding="utf8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        text = run.stdout
        logs.append(text)
        if run.returncode or not all(
            text.count(x) == 1 for x in ("LIN_INIT #0", "LIN_ABI 4.8", "LIN_HANDLES 0", "LIN_EXIT")
        ):
            raise RuntimeError(f"exit {run.returncode}\n{text}")
        result = check(game, WINDOWS, text)
    if original != hashlib.sha256(library.read_bytes()).hexdigest():
        raise RuntimeError("The library changed during a hot update")
    (game.target(WINDOWS) / "native_test.log").write_text("\n".join(logs), encoding="utf8")
    print(result, f"processes={count} DLL={original[:12]}")


def packaged(game, target):
    folder = game.packages(target) / "fixed"
    path = game.target(target) / "packaged.log"
    args = ["--headless", "--quit-after", "120", "--", "--smoke"]
    if target == WINDOWS:
        exe = folder / (game.product + ".exe")
        if path.exists():
            path.unlink()
        p = subprocess.run(
            [exe, "--log-file", path, *args],
            capture_output=True,
            timeout=90,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        text = path.read_text(encoding="utf8") if path.exists() else p.stdout.decode(errors="replace")
    else:
        exe = folder / (game.product + ".x86_64")
        distro = os.getenv("LIN_GAME_WSL", "Ubuntu-24.04")
        p = subprocess.run(
            ["wsl.exe", "-d", distro, "--exec", "./" + exe.name, *args],
            cwd=folder,
            capture_output=True,
            timeout=90,
        )
        text = p.stdout.decode("utf8", "replace")
        path.write_text(text, encoding="utf8")
    if p.returncode:
        raise RuntimeError(f"exit {p.returncode}\n{text}\n{p.stderr[-800:]}")
    print(check(game, target, text))
