"""Regenerate the small CJK UI font from the pinned, OFL-licensed Google Fonts download."""

import hashlib
import json
import subprocess
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "thirdpart/downloads/noto.ttf"
FONT = ROOT / "examples/tower/godot/fonts/meadow.ttf"
SPEC = json.loads((ROOT / "thirdpart/dependencies.json").read_bytes())["noto_sans_sc"]
URL, SHA = SPEC["url"], SPEC["sha256"]


def make_font():
    SOURCE.parent.mkdir(exist_ok=True)
    if not SOURCE.exists():
        subprocess.run(["curl.exe", "-fsSL", URL, "-o", SOURCE], check=True)
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SHA:
        raise ValueError("Check Noto Sans SC provenance before updating the pinned font")
    text = "−×＋。！？【】「」·，…　"
    text += "".join(p.read_text(encoding="utf-8") for p in (ROOT / "examples/tower/godot").glob("*.gd"))
    text += "".join(chr(i) for i in range(32, 127))
    font = TTFont(SOURCE, recalcTimestamp=False)
    sub = subset.Subsetter()
    sub.populate(text=text)
    sub.subset(font)
    instantiateVariableFont(font, {"wght": 650}, inplace=True)
    for r in font["name"].names:
        names = {
            1: "Meadow",
            2: "Semibold",
            3: "Meadow Semibold",
            4: "Meadow Semibold",
            6: "Meadow-Semibold",
            16: "Meadow",
            17: "Semibold",
        }
        if r.nameID in names:
            r.string = names[r.nameID].encode(r.getEncoding())
    font.save(FONT)
    print(FONT, FONT.stat().st_size)


if __name__ == "__main__":
    make_font()
