"""Run the packaged game on a dedicated LDPlayer instance, with ADB left disabled."""

import base64
import hashlib
import json
import os
import re
import struct
import subprocess
import time
import uuid
from pathlib import Path

LD = Path(os.environ.get("LDPLAYER_HOME", "C:/leidian/LDPlayer14"))


class Device:
    def __init__(self, game, target, index=0):
        self.game = game
        self.target = target
        self.abi = "arm64-v8a" if target == "aarch64-android" else "x86_64"
        self.out = game.target(target) / "ldplayer"
        self.out.mkdir(exist_ok=True)
        self.package = game.android_id
        self.index = str(index)

    @staticmethod
    def shell(*args):
        p = subprocess.run(args, capture_output=True, timeout=45)
        if p.returncode:
            raise RuntimeError(f"{args[0]} failed: {p.stderr.decode(errors='replace')}")
        return p.stdout.decode("utf8", "replace").replace("\r", "").strip()

    def device(self, *args):
        return self.shell(LD / "ld.exe", "-s", self.index, *args)

    def ctl(self, action, *args):
        return self.shell(LD / "ldconsole.exe", action, "--index", self.index, *args)

    def wait(self, test, message, timeout=25):
        start = time.monotonic()
        while time.monotonic() - start < timeout:
            result = test()
            if result:
                return result
            time.sleep(0.25)
        raise TimeoutError(message)

    def boot(self):
        if "running" != self.ctl("isrunning").lower():
            self.ctl("launch")
        self.wait(lambda: self.device("getprop", "sys.boot_completed") == "1", "LDPlayer did not boot", 90)
        print(
            "LDPlayer",
            self.index,
            "Android",
            self.device("getprop", "ro.build.version.release"),
            "ABI",
            self.device("getprop", "ro.product.cpu.abilist"),
        )

    def digest(self, package):
        name = self.device("pm", "path", package)
        if name.startswith("package:") and name.endswith("/base.apk"):
            value = self.device("sha256sum", name[8:])
            if value:
                return value.split()[0]
        return ""

    def install(self, apk, package, abi):
        sha = hashlib.sha256(apk.read_bytes()).hexdigest()
        old = self.digest(package)
        self.device("am", "force-stop", package)
        if old != sha:
            for attempt in range(3):
                self.ctl("installapp", "--filename", str(apk))
                try:
                    self.wait(
                        lambda: self.digest(package) == sha,
                        f"{apk.name} was not installed. Check matching test signatures.",
                        12,
                    )
                    break
                except TimeoutError:
                    if attempt == 2:
                        raise
            # PackageManager can expose base.apk briefly before the package is unfrozen.
            time.sleep(1.2)
        details = self.device("dumpsys", "package", package)
        if f"primaryCpuAbi={abi}" not in details:
            raise RuntimeError("PackageManager selected an unexpected ABI")
        print(apk.name, "sha256=" + sha)
        return old, sha

    def launch(self, package, marker, path, timeout=40):
        stamp = self.device("date", "+%m-%d_%H:%M:%S.%3N").replace("_", " ")
        self.since = stamp
        self.pid = None
        start = time.monotonic()
        self.device("am", "start", "-n", package + "/com.godot.game.GodotAppLauncher")

        def ready():
            txt = self.log()
            path.write_text(txt + "\n", encoding="utf8")
            if marker in txt or "_INIT_FAILED" in txt or "_RESULT FAIL" in txt:
                return txt

        log = self.wait(ready, f"Missing {marker}, see {path}", timeout)
        if marker not in log or any(key in log for key in ("ERROR:", "CHECK_FAILED", "_INIT_FAILED")):
            raise RuntimeError(log)
        print(f"observed {marker} within {time.monotonic() - start:.2f}s")
        return log

    def log(self):
        raw = self.device("logcat", "-d", "-t", "1600", "-s", "godot:I")
        lines = [
            line for line in raw.splitlines() if line[:18] >= self.since and re.search(r"\bgodot\s*:", line)
        ]
        if not self.pid:
            ids = [s.split()[2] for s in lines if "LIN_GAME_READY" in s or "_INIT_FAILED" in s]
            if ids:
                self.pid = ids[-1]
        return "\n".join(s for s in lines if self.pid is None or s.split()[2] == self.pid)

    def foreground(self):
        lines = self.device("dumpsys", "window", "windows").splitlines()
        if not any("mCurrentFocus=" in line and self.package + "/" in line for line in lines):
            lines = self.device("dumpsys", "window").splitlines()
            if not any("mCurrentFocus=" in line and self.package + "/" in line for line in lines):
                raise RuntimeError("Game is not in the foreground. Stopped screen input.")

    def capture(self, name):
        self.foreground()
        remote = "/sdcard/Download/lin-game-" + uuid.uuid4().hex + ".png"
        self.device("screencap", "-p", remote)
        try:
            expected = self.device("sha256sum", remote).split()[0]
            for _ in range(5):
                try:
                    picture = base64.b64decode("".join(self.device("base64", remote).split()), validate=True)
                    if hashlib.sha256(picture).hexdigest() == expected:
                        break
                except ValueError:
                    pass
            else:
                raise ValueError("LDPlayer screenshot transfer incomplete")
            if not picture.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError("Unexpected screenshot")
            (self.out / name).write_bytes(picture)
            return struct.unpack_from(">II", picture, 16)
        finally:
            self.device("rm", remote)

    def apk(self, test=False):
        suffix = "_smoke" if test else ""
        return (
            self.game.packages(self.target)
            / "fixed"
            / f"{self.game.product}_{self.abi.replace('-', '_')}{suffix}.apk"
        )

    def play(self):
        self.install(self.apk(), self.package, self.abi)
        dest = self.out / "play.log"
        self.launch(self.package, "LIN_GAME_DRAWN", dest)
        time.sleep(0.75)
        width, height = self.capture("start.png")
        g = self.game
        scale = min(width / g.width, height / g.height)
        print("display", width, height)
        recipe = g.path / "tests/touch.json"
        if not recipe.exists():
            return
        script = json.loads(recipe.read_bytes())
        if (width > height) != (g.width > g.height):
            raise ValueError("Device orientation does not match the game")
        for step in script["steps"]:
            if isinstance(step, str):
                if not step.isidentifier():
                    raise ValueError("invalid capture")
                self.capture(step + ".png")
            elif isinstance(step, dict) and set(step) == {"wait"}:
                # Wait for acknowledgement before sending the next touch. Translated
                # ARM64 builds can spend several frames activating a Lin patch.
                key = step["wait"]
                self.wait(lambda: key in self.log(), "No touch acknowledgement: " + key)
            elif isinstance(step, int):
                time.sleep(step / 1000)
            else:
                x, y = step
                if not (0 <= x < g.width and 0 <= y < g.height):
                    raise ValueError(step)
                self.foreground()
                self.device(
                    "input",
                    "tap",
                    str(round(width / 2 + (x - g.width / 2) * scale)),
                    str(round(height / 2 + (y - g.height / 2) * scale)),
                )
                time.sleep(0.24)
        text = self.log()
        dest.write_text(text + "\n", encoding="utf8")
        if not all(key in text for key in script["expect"]) or "ERROR:" in text or "success=false" in text:
            raise RuntimeError(text)
        if "timeline" in script:
            ticks = [int(x) for x in re.findall(script["timeline"], text)]
            if len(ticks) < 2 or ticks != sorted(set(ticks)):
                raise RuntimeError("Simulation did not advance between touch steps")
        print("PASS touch", g.id, self.abi)
        self.device("am", "force-stop", self.package)
        self.launch(self.package, "LIN_GAME_DRAWN", self.out / "ready.log")

    def smoke(self):
        package = self.package + ".smoke"
        old, sha = self.install(self.apk(True), package, self.abi)
        try:
            log = self.launch(package, "_RESULT PASS", self.out / "smoke.log")
            if (
                f"LIN_GAME_READY game={self.game.id} target={self.target} mode=lbc" not in log
                or "code=true" not in log
            ):
                raise RuntimeError(log)
            print(next(line for line in log.splitlines() if "_RESULT PASS" in line))
        finally:
            if not old and self.digest(package) == sha:
                # ldconsole may acknowledge an uninstall without submitting it to Android.
                # Only remove a disposable probe we installed and still own byte-for-byte.
                result = self.device("pm", "uninstall", package)
                if "Success" not in result and self.digest(package) == sha:
                    self.ctl("uninstallapp", "--packagename", package)
                self.wait(lambda: not self.digest(package), "Test package still installed")
                time.sleep(1.25)
