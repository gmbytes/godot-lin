"""Calculate local totals for all files in both exported Web directories."""

import gzip
import hashlib
import json
import sys
from pathlib import Path

import brotli

if __name__ == "__main__" and not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.project import WEB, Game, Web2D


def sizes(game):
    root = game.target(WEB)
    output = root / "sizes.json"
    previous = json.loads(output.read_bytes())["files"] if output.exists() else {}
    dest = game.packages(WEB) / "fixed"
    files = {}
    if not (dest / "godot.wasm").exists():
        raise ValueError("Build both Web exports first")
    for item in sorted(dest.rglob("*")):
        if not item.is_file():
            continue
        name = item.relative_to(dest).as_posix()
        data = item.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if previous.get(name, {}).get("sha256") == digest:
            files[name] = previous[name]
        else:
            files[name] = dict(
                size=len(data),
                sha256=digest,
                gzip_9=len(gzip.compress(data, 9)),
                brotli_11=len(brotli.compress(data, quality=11)),
            )
    totals = {k: sum(part[k] for part in files.values()) for k in ("size", "gzip_9", "brotli_11")}
    output.write_text(json.dumps(dict(sum=totals, files=files), indent=2), encoding="utf8")
    print(root.name, totals, "engine", files["godot.wasm"]["size"], "Lin", files["lin.wasm"]["size"])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python tests/web_sizes.py <game_id>")
    for cls in (Game, Web2D):
        sizes(cls(sys.argv[1]))
