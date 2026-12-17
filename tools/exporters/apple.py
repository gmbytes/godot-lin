"""Build Apple inputs on Windows. This is a cross-link probe, never device validation."""

import json
import os
import shutil
import subprocess
from pathlib import Path

from tools.build.compiler import patched_compiler
from tools.build.pipeline import bundle, fixed_digest, materialize, stage
from tools.project import LIN_VERSION, clean_build
from tools.release.catalog import digest, sign


def tool(name):
    binary = shutil.which(name)
    if binary:
        return Path(binary)
    default = "C:/Programm/AndroidEnv/NDK/toolchains/llvm/prebuilt/windows-x86_64/bin"
    local = Path(os.getenv("LIN_GAME_LLVM", default)) / (name + ".exe")
    if not local.is_file():
        raise RuntimeError(f"Please set LIN_GAME_LLVM to a directory containing {name}")
    return local


def darwin_linker():
    if os.getenv("LIN_GAME_LLD"):
        return [os.environ["LIN_GAME_LLD"], "-flavor", "darwin"]
    if shutil.which("ld64.lld"):
        return ["ld64.lld"]
    # rust-lld can drive the LLVM Mach-O linker without an Apple SDK.
    path = Path.home() / ".rustup/toolchains"
    candidates = sorted(path.glob("stable-*/lib/rustlib/*/bin/rust-lld.exe"))
    if not candidates:
        raise RuntimeError("Set LIN_GAME_LLD to an LLVM linker supporting Darwin")
    return [candidates[0], "-flavor", "darwin"]


def inspect(lib):
    return subprocess.check_output([tool("llvm-nm"), "-g", lib], text=True, errors="replace")


def probe(game, platform):
    if platform not in ("ios", "macos"):
        raise ValueError(platform)
    target = "aarch64-" + platform
    compiler = patched_compiler("apple")
    work, versions = stage(game, target, "native")
    records = bundle(work, versions)
    root = work.parent

    def compile_lib(option, filename):
        subprocess.run(
            [compiler, "build", "--no-cache", "--target", target, option, "-o", "../" + filename],
            cwd=work,
            env=dict(os.environ, LIN_GAME_APPLE_HOST="1"),
            check=True,
            timeout=150,
        )
        return root / filename

    raw = compile_lib("--static", "lin_raw.a")
    scratch = clean_build(root / "link")
    # Re-index a single Mach-O object using BSD's extended-name archive format.
    subprocess.run([tool("llvm-ar"), "x", raw, "lin_mod.o"], cwd=scratch, check=True)
    archive = scratch / "libgame.a"
    subprocess.run([tool("llvm-ar"), "--format=darwin", "rcs", archive, "lin_mod.o"], cwd=scratch, check=True)
    undefined = [line.split()[-1] for line in inspect(archive).splitlines() if line.strip().startswith("U ")]
    if any("lin_" in name or "hot_" in name for name in undefined) or "_pthread_key_create" not in undefined:
        raise RuntimeError("Unexpected runtime imports: " + str(undefined))
    version = "14.0" if platform == "ios" else "11.0"
    trial = scratch / "link_probe.dylib"
    # Resolve the archive by the actual entry symbol. Only Apple system imports remain
    # dynamic in this probe. Neither the trial binary nor the raw archive is shipped.
    command = darwin_linker() + [
        "-dylib",
        "-arch",
        "arm64",
        "-platform_version",
        platform,
        version,
        version,
        "-dead_strip",
        "-fatal_warnings",
        "-undefined",
        "dynamic_lookup",
        "-u",
        "_lin_godot_init",
        archive,
        "-o",
        trial,
    ]
    subprocess.run(command, check=True, timeout=60)
    symbols = inspect(trial)
    if not all((" T " + name) in symbols for name in ["_lin_godot_init", "_lin_game_entry"]):
        raise RuntimeError("Incomplete GDExtension initialization")
    header = subprocess.check_output([tool("llvm-objdump"), "--macho", "--private-headers", trial], text=True)
    if "ARM64" not in header or ("platform " + platform) not in header.lower():
        raise RuntimeError("Wrong Mach-O target")
    output = archive if platform == "ios" else compile_lib("--shared", "libgame.dylib")
    if " T _lin_godot_init" not in inspect(output):
        raise RuntimeError("Missing exported Godot entry")
    dest = clean_build(game.packages(target) / "fixed")
    final = dest / output.name
    shutil.copyfile(output, final)
    sign(game, target, final, records)
    (root / "fixed.sha256").write_text(fixed_digest(game, work))
    project = materialize(game, target, final)
    report = dict(
        lin=LIN_VERSION,
        target=target,
        game=game.id,
        mode="preset",
        sha256=digest(final),
        platform_minimum=version,
        imports=sorted(undefined),
        entry="lin_godot_init",
        test="Mach-O static archive linked by symbol; SDK system imports left dynamic",
        device_tested=False,
        xcode_exported=False,
    )
    (root / "link_report.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(f"PASS {target} Mach-O, entry and static link; no SDK/device test")
    print(project)
