"""Serve signed releases over loopback. Only manifest-listed bytes are exposed."""

import copy
import http.server
import json
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from tools.project import ENGINE, ROOT, WINDOWS
from tools.release.catalog import digest
from tools.release.patch import patch, pointer


def updates(game):
    if game.versions[:3] != [0, 1, 2]:
        raise ValueError("Download tests require profiles 0, 1 and 2")
    baseline = game.target(WINDOWS)
    with tempfile.TemporaryDirectory(dir=game.output) as tmp:
        fixture = copy.copy(game)
        fixture.output = Path(tmp) / "out"
        fixture.path = Path(tmp) / "sources"
        folder = fixture.target(WINDOWS)
        folder.mkdir(parents=True)
        cache = Path(tmp) / "device"
        cache.mkdir()
        for sub in ("fixed", "hot", "resources"):
            shutil.copytree(game.path / sub, fixture.path / sub)
        if (game.path / "upstream.json").is_file():
            shutil.copyfile(game.path / "upstream.json", fixture.path / "upstream.json")
        fixture.key_dir = Path(tmp) / "keys"
        shutil.copytree(game.key_dir, fixture.key_dir)
        for f in ("identity.json", "game.dll", "fixed.sha256", "game.linmeta", "public.txt"):
            shutil.copyfile(baseline / f, folder / f)
        data = fixture.path / "resources/config" / (game.profiles[2]["data"] + ".json")
        config = json.loads(data.read_bytes())
        config["download_probe"] = True
        data.write_text(json.dumps(config), encoding="utf8")
        package = patch(fixture, WINDOWS, 2)
        key = digest(package / "manifest.json")
        prefix = "updates/" + key + "/"
        files = {
            prefix + f.relative_to(package).as_posix(): f.read_bytes()
            for f in package.rglob("*")
            if f.is_file()
        }
        now = time.time_ns() // 1_000_000
        good = pointer(fixture, WINDOWS, key, 2, now)
        versions = {
            "invalid": dict(good, version=0),
            "good": good,
            "old": pointer(fixture, WINDOWS, key, 1, now - 1),
            "rollback": pointer(fixture, WINDOWS, key, 0, now + 1),
        }
        served = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                scenario, _, path = self.path[1:].partition("/")
                served.append((scenario, path))
                if path == "current.json":
                    payload = json.dumps(versions.get(scenario, good)).encode()
                elif path in files:
                    payload = files[path]
                    if path.endswith("manifest.sig") and scenario == "signature":
                        payload = bytes([payload[0] ^ 1]) + payload[1:]
                    if path.endswith("/" + data.name):
                        if scenario == "broken":
                            payload = bytes(len(payload))
                        if scenario == "interrupted":
                            self.send_error(503)
                            return
                else:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                for phase in ("first", "restart"):
                    cmd = [
                        ENGINE,
                        "--headless",
                        "--path",
                        game.godot,
                        "--script",
                        ROOT / "tests/runtime/updates.gd",
                        "--",
                        "--service-suite",
                        f"http://127.0.0.1:{server.server_port}",
                        cache.as_posix(),
                        phase,
                    ]
                    proc = subprocess.run(cmd, capture_output=True, timeout=60)
                    log = (proc.stdout + proc.stderr).decode("utf8", errors="replace")
                    (baseline / f"download_{phase}.log").write_text(log, encoding="utf8")
                    if (
                        proc.returncode
                        or "DOWNLOAD_RESULT PASS" not in log
                        or "ERROR:" in log
                        or "LIN_HANDLES 0" not in log
                    ):
                        raise RuntimeError(log[-1400:])
                    print(next(line for line in log.splitlines() if "DOWNLOAD_RESULT" in line))
            finally:
                server.shutdown()
        rollback = [name for scenario, name in served if scenario == "rollback"]
        if sorted(rollback) != sorted(["current.json", prefix + "manifest.json", prefix + "manifest.sig"]):
            raise RuntimeError("Cached release should not download payloads again")
        print("PASS cached rollback reused verified assets and patches")
