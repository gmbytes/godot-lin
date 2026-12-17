"""Run the actual packaged Godot + Lin web game under an isolated headless browser."""

import http.server
import json
import os
import subprocess
import tempfile
import threading
import time
from functools import partial
from pathlib import Path

from tools.project import ROOT

CHROME = Path(os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"))


def test(game, dest=None, benchmark=False):
    dest = dest or game.packages("wasm32-none") / "fixed"
    scenario = game.path / "tests/browser.json"
    actions = json.loads(scenario.read_bytes()) if scenario.is_file() else []
    result = threading.Event()
    messages = []

    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if benchmark and self.path in ("/", "/index.html"):
                # Instrument the local response only. The production page and WASM remain untouched.
                html = (dest / "index.html").read_text(encoding="utf8")
                script = (ROOT / "tests/platforms/browser_timing.js").read_text(encoding="utf8")
                timing = (
                    "<script>window.benchActions="
                    + json.dumps(actions).replace("</", "<\\/")
                    + ";"
                    + script
                    + "</script>"
                )
                html = html.replace("<body>", "<body>" + timing)
                html = html.replace("console.log(text);", "window.markStartup(text); console.log(text);", 1)
                body = html.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=UTF-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                super().do_GET()

        def do_POST(self):
            if self.path != "/__test":
                self.send_error(404)
                return
            size = int(self.headers.get("Content-length", "0"))
            txt = self.rfile.read(min(8192, size)).decode("utf8", "replace")
            messages.append(txt)
            self.send_response(204)
            self.end_headers()
            if "LIN_GAME_DRAWN" in txt or any(
                k in txt for k in ("_RESULT ", "WEB_FAILURE", "ERROR:", "verification failed", "init failed")
            ):
                result.set()

    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(dest))) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory(dir=game.output, ignore_cleanup_errors=True) as temp:
            url = f"http://127.0.0.1:{server.server_port}/" + ("" if benchmark else "?smoke=1")
            cmd = [
                CHROME,
                "--headless",
                "--no-first-run",
                "--no-default-browser-check",
                "--user-data-dir=" + temp,
                url,
            ]
            p = subprocess.Popen(
                cmd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                result.wait(55)
                time.sleep(0.6)
            finally:
                p.terminate()
                p.wait(timeout=10)
                server.shutdown()
    if benchmark:
        if not messages or "LIN_GAME_DRAWN" not in messages[0]:
            raise RuntimeError("Missing first draw: " + str(messages[-2:]))
        sample = json.loads(messages[0])
        for action in actions:
            if not any(action["expect"] in entry["msg"] for entry in sample.get("inputs", [])):
                raise RuntimeError("No reply to " + str(action) + " in " + str(sample))
        return sample
    log = "\n".join(messages)
    print(log)
    (game.target("wasm32-none") / "web_test.log").write_text(log, encoding="utf8")
    if (
        f"LIN_GAME_READY game={game.id} target=wasm32-none mode=preset" not in log
        or "_RESULT PASS" not in log
        or "code=false" not in log
        or any(
            err in log for err in ("ERROR:", "CHECK_FAILED", "TypeError:", "ReferenceError:", "WEB_FAILURE")
        )
    ):
        raise RuntimeError("Web smoke failed")


def measure(game, count, platform):
    import hashlib
    import re
    import statistics

    from tools.project import WEB, MiniGame, Web2D

    targets = ["web", "web-2d", "wechat"] if platform == "compare" else [platform]
    samples = {key: [] for key in targets}
    games = {"web": game, "web-2d": Web2D(game.id), "wechat": MiniGame(game.id)}
    for i in range(count):
        for key in targets:
            selected = games[key]
            folder = selected.target(WEB)
            dest = folder / "client_probe" if key == "wechat" else selected.packages(WEB) / "fixed"
            if not (dest / "index.html").is_file():
                raise ValueError(f"Run python game.py test {game.id} -p {key} first")
            sample = test(selected, dest, benchmark=True)
            sample["godot_ms"] = int(re.search(r"time_ms=(\d+)", sample["msg"])[1])
            sample["lin_sha256"] = hashlib.sha256((dest / "lin.wasm").read_bytes()).hexdigest()
            samples[key].append(sample)
            calls = sample["marks"]["gpu"]["linkProgram"]["calls"]
            in_play = sample.get("play_gpu", {}).get("linkProgram", {}).get("calls", calls)
            print(f"{key} round {i + 1}: first frame {sample['navigated_ms']} ms, links {calls} -> {in_play}")
    if len({it["lin_sha256"] for group in samples.values() for it in group}) != 1:
        raise ValueError("The measured builds do not use the same Lin WASM")
    for key, group in samples.items():
        median = statistics.median(item["navigated_ms"] for item in group)
        report = dict(
            game=game.id,
            browser=CHROME.name,
            platform=key,
            samples=group,
            median_ms=median,
            note="Isolated Chrome headless, fresh profile, uncompressed loopback. Navigation start to Godot first draw, excluding Chrome startup. No WeChat client.",
        )
        (games[key].target(WEB) / "startup.json").write_text(json.dumps(report, indent=2), encoding="utf8")
        print(f"PASS startup {key} samples={len(group)} median={median} ms")
