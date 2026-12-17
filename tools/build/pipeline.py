"""Materialize one game for one target. A game can never pull in another game's code."""

import hashlib
import shutil
import subprocess
import zipfile

from tools.build.rules import bundle, collect, compile_patches, install_sources
from tools.build.upstream import vendor
from tools.dependencies import download
from tools.project import (
    BINDINGS,
    DEPENDENCIES,
    ENGINE,
    FIXED,
    LIN_VERSION,
    PLATFORMS,
    TOOLCHAINS,
    WEB,
    WINDOWS,
    clean_build,
    generated,
)

PACKAGE = f"lin-{LIN_VERSION}-windows-x86_64"
SHA256 = DEPENDENCIES["lin"]["windows_sha256"]
LIN = TOOLCHAINS / PACKAGE / "bin/lin.exe"


def sdk():
    TOOLCHAINS.mkdir(parents=True, exist_ok=True)
    archive = download(DEPENDENCIES["lin"]["windows_url"], SHA256)
    if not LIN.exists():
        with zipfile.ZipFile(archive) as z:
            z.extractall(TOOLCHAINS)
    if hashlib.sha256(LIN.read_bytes()).hexdigest() != DEPENDENCIES["lin"]["compiler_sha256"]:
        raise RuntimeError("Compiler differs from the pinned Lin " + LIN_VERSION + " binary")
    version = subprocess.check_output([LIN, "version"], text=True).split()
    if version[:2] != ["lin", LIN_VERSION]:
        raise RuntimeError("Expected Lin " + LIN_VERSION)


def stage(game, target, backend, output=None, *, preset=False):
    sdk()
    root = output or game.target(target)
    work = clean_build(root / "source")
    modules = clean_build(root / "modules")
    (work / "src").mkdir()
    (work / "rules").mkdir()
    for sub in ("fixed/game_rules_base", "hot"):
        shutil.copytree(game.path / sub, modules / sub)
    vendor(game, work, modules)
    versions = collect(game, modules)
    shutil.copyfile(FIXED / "lin.toml", work / "lin.toml")
    for sub in ("game_bootstrap", "game_state"):
        for file in (game.path / "fixed" / sub).rglob("*.lin"):
            dest = work / "src" / file.relative_to(game.path / "fixed" / sub)
            if dest.exists() or dest.name in ("_host.lin", "_profiles.lin", "_policy.lin"):
                raise ValueError("Game file conflicts with a framework module: " + str(file))
            dest.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(file, dest)
    (work / "godot").mkdir()
    shutil.copyfile(BINDINGS / "lin.toml", work / "godot/lin.toml")
    shutil.copyfile(BINDINGS / "generated/scene.lin", work / "godot/scene.lin")
    for src in (BINDINGS / "runtime", PLATFORMS / backend):
        for path in src.glob("*.lin"):
            dest = work / "src/_host.lin" if path.name == "entry.lin" else work / "godot" / path.name
            shutil.copyfile(path, dest)
    if backend == "native":
        shutil.copyfile(BINDINGS / "generated/abi.lin", work / "godot/abi.lin")
        shutil.copyfile(FIXED / "game_rules_base/lin.toml", work / "rules/lin.toml")
        fixed_only = preset or target.endswith(("-ios", "-macos", "-iossim"))
        policy = "preset.lin" if fixed_only else "bytecode.lin"
        shutil.copyfile(PLATFORMS / "policies" / policy, work / "src/_policy.lin")
        if target.endswith(("-ios", "-macos")):
            # The private Apple compiler supplies an outer TLS/GC initialization entry.
            host = work / "src/_host.lin"
            source = host.read_text(encoding="utf8")
            if source.count('@Export("lin_godot_init")') != 1:
                raise ValueError("Missing Godot entry")
            host.write_text(
                source.replace('@Export("lin_godot_init")', '@Export("lin_game_entry")'), encoding="utf8"
            )
        if not fixed_only:
            install_sources(versions[0], work / "rules")
    return work, versions


def fixed_digest(game, work):
    """Pin code and authored scene content. hot/resources remain independently replaceable."""
    digest = hashlib.sha256(("lin-" + LIN_VERSION + "\0").encode())
    for folder, prefix in ((work, "lin"), (FIXED, "framework"), (game.godot, "godot")):
        for item in sorted(folder.rglob("*")):
            rel = item.relative_to(folder)
            if not item.is_file() or any(p in (".lin", ".godot", "__pycache__") for p in rel.parts):
                continue
            # A build-only Python generator never ships. Its generated Lin bindings do.
            if prefix == "framework" and rel.parts[:2] == ("godot_lin", "generator"):
                continue
            if prefix == "godot" and (
                rel.parts[0] in ("packages", "framework") or rel.parts[:2] == ("addons", "godot_lin")
            ):
                continue
            if item.name.endswith((".uid", ".import", ".pyc")) or item.name in (
                "export_presets.cfg",
                "export_credentials.cfg",
            ):
                continue
            digest.update((prefix + "/" + rel.as_posix() + "\0").encode())
            digest.update(hashlib.sha256(item.read_bytes()).digest())
    return digest.hexdigest()


def compile_native(game, target=WINDOWS):
    from tools.release.catalog import sign

    compiler = LIN
    if target != WINDOWS:
        from tools.build.compiler import elf_compiler

        compiler = elf_compiler()
    work, versions = stage(game, target, "native")
    name = "game.dll" if target == WINDOWS else "libgame.so"
    root = work.parent
    output = root / name
    subprocess.run(
        [
            compiler,
            "build",
            "--no-cache",
            "--shared",
            "--target",
            target,
            "--hot-update",
            "--emit-meta",
            "../game.linmeta",
            "-o",
            "../" + name,
        ],
        cwd=work,
        check=True,
    )
    records = compile_patches(game, target, work, compiler, versions)
    sign(game, target, output, records, root / "game.linmeta")
    (root / "fixed.sha256").write_text(fixed_digest(game, work))
    return output


def compile_web(game):
    from tools.release.catalog import sign

    work, versions = stage(game, WEB, "web")
    records = bundle(work, versions)
    subprocess.run([LIN, "build", "--target", WEB, "--shared", "-o", "../lin.wasm"], cwd=work, check=True)
    output = work.parent / "lin.wasm"
    sign(game, WEB, output, records)
    (work.parent / "fixed.sha256").write_text(fixed_digest(game, work))
    return output


def materialize(game, target, binary, editor=False):
    from tools.release.catalog import embed

    if editor and target != WINDOWS:
        raise ValueError("Only the Windows editor uses the authored game project directly")
    if editor:
        project = game.godot
    else:
        project = clean_build(game.target(target) / "project")

        def ignored(folder, names):
            here = str(folder).replace("\\", "/")
            if here == game.godot.as_posix():
                return [".godot", "framework", "packages", "export_presets.cfg", "export_credentials.cfg"]
            return ["godot_lin"] if here == (game.godot / "addons").as_posix() else []

        shutil.copytree(game.godot, project, ignore=ignored, dirs_exist_ok=True)
    framework = generated(project, "framework")
    for layer in ("game_bootstrap", "game_resources", "game_state", "game_services"):
        shutil.copytree(FIXED / layer, framework / layer, ignore=shutil.ignore_patterns("*.lin"))
    addon = generated(project, "addons/godot_lin")
    embed(game, target, project, addon)
    if target != WEB:
        (addon / "bin").mkdir()
        shutil.copyfile(binary, addon / "bin" / binary.name)
        ext = (PLATFORMS / "native/game.gdextension").read_text()
        if target != WINDOWS:
            arch, os_name = target.split("-")
            tag = os_name + "." + ("arm64" if arch == "aarch64" else arch)
            ext = ext.replace("windows.x86_64", tag).replace("game.dll", binary.name)
        (addon / "game.gdextension").write_text(ext, encoding="utf8")
        # Load at engine startup even on the first import. Late discovery during editor
        # filesystem scanning caused a reproducible shutdown crash with this toolchain.
        registry = project / ".godot/extension_list.cfg"
        registry.parent.mkdir(exist_ok=True)
        registered = registry.read_text(encoding="utf8").splitlines() if registry.exists() else []
        entry = "res://addons/godot_lin/game.gdextension"
        if entry not in registered:
            registry.write_text("\n".join([*registered, entry]) + "\n", encoding="utf8")
    return project


def import_project(project, logfile, editor=ENGINE):
    with logfile.open("w", encoding="utf8") as log:
        result = subprocess.run(
            [editor, "--headless", "--path", project, "--import"],
            stdout=log,
            stderr=subprocess.STDOUT,
            timeout=120,
        )
    output = logfile.read_text(encoding="utf8", errors="replace")
    if result.returncode or "ERROR:" in output:
        raise RuntimeError(f"Godot import failed ({result.returncode}). See {logfile}\n" + output[-1800:])


def windows(game):
    project = materialize(game, WINDOWS, compile_native(game), editor=True)
    import_project(project, game.target(WINDOWS) / "import.log")
    return project


def prepare_export(game, target):
    binary = compile_native(game, target)
    project = materialize(game, target, binary)
    if target != WINDOWS:
        # On Windows the Godot export editor loads a local editor extension only.
        editor_lib = game.target(WINDOWS) / "game.dll"
        if not editor_lib.is_file():
            editor_lib = compile_native(game, WINDOWS)
        ext = project / "addons/godot_lin/game.gdextension"
        with ext.open("a") as f:
            f.write('\nwindows.x86_64 = "res://addons/godot_lin/bin/game.dll"\n')
        shutil.copyfile(editor_lib, ext.parent / "bin/game.dll")
    return project
