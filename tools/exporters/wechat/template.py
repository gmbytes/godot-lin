"""Build one exact Godot template for the mini-game exporter, isolated from the Web SDK."""

import hashlib
import json
import os
import shutil
import subprocess
import zipfile

from tools.dependencies import repository
from tools.project import DEPENDENCIES, ENGINE, OUT, PLATFORMS, ROOT

PLUGIN_COMMIT = DEPENDENCIES["godot_for_minigame"]["commit"]
ENGINE_COMMIT = DEPENDENCIES["godot"]["commit"]
SOURCE = PLATFORMS / "wechat"
ENGINE_CACHE = OUT / "templates/compact_2d"
TEMPLATE_VERSION = "4.8.0.stable"


def plugin():
    repo = repository("godot_for_minigame", DEPENDENCIES["godot_for_minigame"])
    if subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip() != PLUGIN_COMMIT:
        raise RuntimeError("Use the pinned Godot Mini Game version in thirdpart/sources")
    return repo / "addons/godot_mini_game"


def validate_wasm(path):
    distro = os.getenv("LIN_GAME_WSL", "Ubuntu-24.04")
    command = [
        "wsl.exe",
        "-d",
        distro,
        "--exec",
        "/bin/bash",
        "-c",
        'export PATH="$HOME/.cache/lin_game/godot_48_wasm/host/usr/bin:$PATH"; '
        'wasm-validate --disable-simd "$1"',
        "wasm-check",
        path.relative_to(ROOT).as_posix(),
    ]
    subprocess.run(command, cwd=ROOT, check=True, capture_output=True, timeout=45)


def template():
    from brotli import compress, decompress

    base = ENGINE_CACHE
    base.mkdir(parents=True, exist_ok=True)
    archive = base / "godot.zip"
    engine = subprocess.check_output([ENGINE, "--version"], text=True)
    if "4.8.stable" not in engine or ENGINE_COMMIT[:9] not in engine:
        raise RuntimeError("Unexpected Godot version " + engine)
    if not archive.exists():
        script = (PLATFORMS / "web/build_engine.sh").relative_to(ROOT).as_posix()
        with (base / "build.log").open("wb") as log:
            subprocess.run(
                ["wsl.exe", "-d", os.getenv("LIN_GAME_WSL", "Ubuntu-24.04"), "--exec", "/bin/bash", script],
                stdout=log,
                stderr=subprocess.STDOUT,
                cwd=ROOT,
                check=True,
            )
    with zipfile.ZipFile(archive) as bundle:
        js, wasm = bundle.read("godot.js"), bundle.read("godot.wasm")
    if b"GodotJSWrapper" not in js or b"copyToFS" not in js or not wasm.startswith(b"\0asm"):
        raise RuntimeError("Missing Web wrapper, bridge or WASM")
    (base / "godot.wasm").write_bytes(wasm)
    validate_wasm(base / "godot.wasm")
    packed = base / "bundle"
    packed.mkdir(parents=True, exist_ok=True)
    (packed / "godot.js").write_bytes(js)
    compressed = packed / "godot.wasm.br"
    if not compressed.exists() or decompress(compressed.read_bytes()) != wasm:
        compressed.write_bytes(compress(wasm, quality=11))
    if decompress(compressed.read_bytes()) != wasm:
        raise RuntimeError("Brotli round trip failed")
    hashes = {
        name: {"sha256": hashlib.sha256((packed / name).read_bytes()).hexdigest()}
        for name in ["godot.js", "godot.wasm.br"]
    }
    shutil.copyfile(base / "godot_copyright.txt", packed / "GODOT_COPYRIGHT.txt")
    (packed / "version.txt").write_text(TEMPLATE_VERSION + "\n", encoding="utf8")
    meta = dict(
        schema=1,
        godot=dict(version=TEMPLATE_VERSION, commit=ENGINE_COMMIT),
        emscriptenVersion="6.0.12",
        profile="2d_full",
        target="release",
        revision=2,
        bridgeAbi=1,
        features=dict(simd=False, threads=False, wasmExceptions=False),
        artifacts=hashes,
    )
    (packed / "template.json").write_text(json.dumps(meta, indent=2), encoding="utf8")
    with zipfile.ZipFile(base / "godot_4_8_wechat.zip", "w", compression=zipfile.ZIP_DEFLATED) as out:
        for name in ("godot.js", "godot.wasm.br", "template.json", "GODOT_COPYRIGHT.txt", "version.txt"):
            out.write(packed / name, name)
    print(
        "Verified Godot 4.8 mini-game template:",
        len(wasm),
        "WASM bytes,",
        compressed.stat().st_size,
        "Brotli bytes",
    )
    return packed


if __name__ == "__main__":
    template()
