"""Loopback-only HTTP and WebSocket fixtures. Nothing leaves the development machine."""

import base64
import hashlib
import http.server
import subprocess
import threading

from tools.project import ENGINE, ROOT, WINDOWS


class Fixture(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/socket" and self.headers.get("Upgrade", "").lower() == "websocket":
            seed = self.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            accept = base64.b64encode(hashlib.sha1(seed.encode()).digest()).decode()
            self.send_response_only(101, "Switching Protocols")
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", accept)
            self.end_headers()
            self.close_connection = True
            self.connection.settimeout(6)
            # Test fixture handles one short, masked text frame and echoes it.
            header = self.rfile.read(2)
            if len(header) != 2 or header[0] != 0x81 or not header[1] & 128 or header[1] & 127 > 125:
                return
            mask = self.rfile.read(4)
            msg = self.rfile.read(header[1] & 127)
            data = bytes(value ^ mask[i % 4] for i, value in enumerate(msg))
            self.wfile.write(bytes([0x81, len(data)]) + data)
            self.wfile.flush()
            self.rfile.read(2)
            return
        if self.path != "/fixture":
            self.send_error(404)
            return
        data = b"lin-local-test"
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def services(game):
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            result = subprocess.run(
                [
                    ENGINE,
                    "--headless",
                    "--path",
                    game.godot,
                    "--script",
                    ROOT / "tests/runtime/services.gd",
                    "--",
                    "--service-suite",
                    str(server.server_port),
                ],
                timeout=40,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                encoding="utf8",
                errors="replace",
            )
        finally:
            server.shutdown()
    text = result.stdout
    (game.target(WINDOWS) / "services.log").write_text(text, encoding="utf8")
    print(text)
    if (
        result.returncode
        or "SERVICES_RESULT PASS" not in text
        or any(k in text for k in ("ERROR:", "WARNING:", "CHECK_FAILED"))
    ):
        raise RuntimeError("Framework service tests failed")
