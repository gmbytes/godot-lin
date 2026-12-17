"""Exact-version WeChat project assembly and local loader checks, without a WeChat account."""

import json
import os
import re
import shutil
import subprocess
import zipfile

from tools.build.pipeline import compile_web, import_project, materialize
from tools.exporters.wechat.template import (
    PLUGIN_COMMIT,
    SOURCE,
    plugin,
    template,
    validate_wasm,
)
from tools.project import (
    ENGINE,
    PLATFORMS,
    ROOT,
    WEB,
    WECHAT_TARGET,
    MiniGame,
    clean_build,
)
from tools.release.catalog import digest


def loader(game, binary, dest):
    fingerprint = digest(binary)
    if json.loads((game.target(WEB) / "identity.json").read_bytes())["build"] != fingerprint:
        raise RuntimeError("Lin WASM no longer matches the fixed package")
    shutil.copyfile(binary, dest / "lin.wasm")
    shutil.copyfile(PLATFORMS / "web/lin_host.js", dest / "lin_host.js")
    code = (SOURCE / "lin_boot.js").read_text(encoding="utf8")
    (dest / "lin_boot.js").write_text(code.replace("@DIGEST@", fingerprint), encoding="utf8")
    args = ["node", ROOT / "tests/platforms/wechat_loader.js", dest]
    recipe = game.path / "tests/wasm.json"
    if recipe.is_file():
        args.append(recipe)
    result = subprocess.check_output(args, text=True, timeout=40)
    print(result.strip())
    (game.target(WEB) / "loader.log").write_text(result, encoding="utf8")


def probe(source_game, platform):
    game = MiniGame(source_game.id)
    binary = compile_web(game)
    dest = clean_build(game.target(WEB) / "probe")
    loader(game, binary, dest)


def verify_engine_glue(dest):
    # Verify the final file at both export and ZIP creation, including builds
    # created before the current WeChat adapter was installed.
    from tools.exporters.wechat.adapter import EVENT_PATCH

    glue = dest / "js/libs/godot.js"
    manifest = json.loads((dest / ".godot-mini-game-export.json").read_bytes())
    if manifest["output_artifacts"]["js/libs/godot.js"]["sha256"] != digest(glue):
        raise RuntimeError("WeChat engine glue differs from the exporter manifest")
    if glue.read_text(encoding="utf8").count(EVENT_PATCH) != 1:
        raise RuntimeError("Outdated WeChat canvas adapter. Re-export the game with -p wechat.")
    subprocess.run(["node", ROOT / "tests/platforms/wechat_targets.js", dest], check=True, timeout=15)


def fingerprints(folder):
    """Only regular files from this directory are valid mini-game inputs."""
    if not folder.is_dir() or folder.absolute() != folder.resolve():
        raise ValueError(f"Expected a local mini-game folder: {folder}")
    files = {}
    for path in sorted(folder.rglob("*")):
        if path.is_symlink() or path.is_junction() or path.absolute() != path.resolve():
            raise ValueError(f"Unexpected link in mini-game folder: {path}")
        if path.is_file():
            files[path.relative_to(folder).as_posix()] = digest(path)
    return files


def verified_files(game):
    """Check the complete export before handing it to tests, the IDE or a ZIP."""
    root = game.output / WECHAT_TARGET
    package = root / "packages/fixed"
    report = root / "wechat_report.json"
    if not report.is_file():
        raise ValueError(f"Run python game.py export {game.id} -p wechat first")
    spec = json.loads(report.read_bytes())
    identity = json.loads((root / "identity.json").read_bytes())
    files = fingerprints(package)
    if (
        spec["plugin"] != PLUGIN_COMMIT
        or files != spec["files"]
        or identity["game"] != game.id
        or identity["build"] != files.get("lin.wasm")
    ):
        raise ValueError(f"WeChat export changed. Run python game.py export {game.id} -p wechat")
    verify_engine_glue(package)
    return files


def export(source_game):
    game = MiniGame(source_game.id)
    binary = compile_web(game)
    official = plugin()
    template_dir = template()
    validate_wasm(binary)
    project = materialize(game, WEB, binary)
    root = game.target(WEB)
    from tools.exporters.web import configure_2d

    configure_2d(project)
    addon = project / "addons/godot_mini_game"
    if addon.exists():
        raise RuntimeError("The staged game already has a mini-game addon")
    shutil.copytree(official, addon, ignore=shutil.ignore_patterns("engine", ".godot", "*.uid"))
    shutil.copytree(template_dir, addon / "engine")
    from tools.exporters.wechat.adapter import adapt

    adapt(addon)
    # Customize the input to the exporter. Its ownership manifest hashes the actual entry code.
    src = addon / "templates/wechat/game.js"
    content = src.read_text(encoding="utf8")
    if content.count("loader.load().catch(") != 1:
        raise RuntimeError("Unexpected mini-game startup")
    content = 'import "./lin_host";\nimport "./lin_boot";\n' + content.replace(
        "loader.load().catch(",
        "globalThis.startLinGame(PlatformRuntime.getNativeWebAssemblyApis()[0], PlatformRuntime.global)\n"
        "  .then(() => loader.load()).catch(",
    )
    src.write_text(content, encoding="utf8")
    cfg = (PLATFORMS / "web/export_presets.cfg").read_text()
    cfg = cfg.replace('exclude_filter=""', 'exclude_filter="addons/godot_mini_game/*"')
    (project / "export_presets.cfg").write_text(cfg, encoding="utf8")
    import_project(project, root / "import.log")
    dest = clean_build(game.packages(WEB) / "fixed")
    appid = os.getenv("LIN_GAME_WECHAT_APPID", "touristappid")
    if not re.fullmatch("touristappid|wx[0-9a-fA-F]{16}", appid):
        raise ValueError("Expected a WeChat AppID or touristappid")
    cmd = [
        ENGINE,
        "--headless",
        "--path",
        project,
        "--script",
        SOURCE / "export.gd",
        "--",
        dest.as_posix(),
        appid,
        "landscape" if game.width >= game.height else "portrait",
    ]
    logfile = root / "export.log"
    with logfile.open("wb") as log:
        result = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT, timeout=180)
    text = logfile.read_text(encoding="utf8", errors="replace")
    if result.returncode or "MINI_EXPORT_OK" not in text or "ERROR:" in text:
        raise RuntimeError("WeChat export failed\n" + text[-1900:])
    loader(game, binary, dest)
    if not (dest / "game.js").read_text(encoding="utf8").count("startLinGame") == 1:
        raise RuntimeError("Lin startup is missing from WeChat game.js")
    for name in (
        "engine/godot.zip",
        "engine/godot.wasm.br",
        "js/libs/godot.js",
        "project.config.json",
        "game.json",
    ):
        if not (dest / name).is_file():
            raise RuntimeError("Missing " + name)
    verify_engine_glue(dest)
    if digest(dest / "engine/godot.wasm.br") != digest(template_dir / "godot.wasm.br"):
        raise RuntimeError("Mini-game template mismatch")
    with zipfile.ZipFile(dest / "engine/godot.zip") as assets:
        if (
            any(
                "godot_mini_game/" in p or p.endswith((".lbc", ".dll", ".so", ".pem", ".wasm", ".br"))
                for p in assets.namelist()
            )
            or "addons/godot_lin/identity.json" not in assets.namelist()
        ):
            raise RuntimeError("Unsafe or incomplete WeChat resource pack: " + str(assets.namelist()[:9]))
    sizes = {}
    files = {}
    for file in sorted(dest.rglob("*")):
        if file.is_file():
            key = file.relative_to(dest).as_posix()
            group = key.split("/")[0] if key.startswith(("engine/", "subpacks/")) else "main"
            sizes[group] = sizes.get(group, 0) + file.stat().st_size
            files[key] = digest(file)
    report = {"plugin": PLUGIN_COMMIT, "bytes": sizes, "files": files, "device_tested": False}
    (root / "wechat_report.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print("WeChat game directory:", dest, "bytes:", sizes)
    return dest


def test_client(source_game):
    """Chrome provides WebGL and a file-based loader stand-in, not the WeChat SDK."""
    import brotli

    from tests.platforms import web
    from tools.exporters.web import index_page

    game = MiniGame(source_game.id)
    root = game.target(WEB)
    package = game.packages(WEB) / "fixed"
    verified_files(game)
    entry = subprocess.check_output(
        ["node", "--experimental-vm-modules", ROOT / "tests/platforms/wechat_entry.js", package],
        text=True,
        timeout=25,
    )
    print(entry.strip())
    (root / "entry.log").write_text(entry, encoding="utf8")
    dest = clean_build(root / "client_probe")
    for name in ["lin.wasm", "lin_boot.js", "lin_host.js"]:
        shutil.copyfile(package / name, dest / name)
    shutil.copyfile(package / "engine/godot.zip", dest / "godot.zip")
    shutil.copyfile(package / "js/libs/godot.js", dest / "godot.js")
    (dest / "godot.wasm").write_bytes(brotli.decompress((package / "engine/godot.wasm.br").read_bytes()))
    page = index_page(game)
    page = page.replace(
        '<script src="godot.js">',
        "<script>window.GameGlobal = window;</script>\n"
        '<script src="lin_boot.js"></script><script src="godot.js">',
    )
    page = page.replace("game.pck", "godot.zip").replace(
        "canvasResizePolicy:0,", "canvasResizePolicy:0,persistentPaths:[],"
    )
    start = page.index("const decoder =")
    end = page.index("await Promise.all(", start)
    page = (
        page[:start]
        + """const loadLin = () => startLinGame({
            async instantiate(path, imports) {
                const bytes = await (await fetch(path)).arrayBuffer();
                return WebAssembly.instantiate(bytes, imports);
            }
        }, GameGlobal, test);
        """
        + page[end:]
    )
    (dest / "index.html").write_text(page, encoding="utf8")
    web.test(game, dest)
    print("PASS exported engine, Lin WASM, Godot pack and patched JS in Chrome; no WeChat client")
