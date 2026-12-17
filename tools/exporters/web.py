"""One Godot Web host, one Lin WASM, shared by all game projects."""

import html
import shutil
import subprocess
import zipfile

from tools.build.pipeline import compile_web, import_project, materialize
from tools.exporters.templates import template
from tools.project import ENGINE, PLATFORMS, WEB, Web2D, clean_build


def configure_2d(project):
    settings = project / "project.godot"
    text = settings.read_text(encoding="utf8")
    if "[rendering]" not in text:
        text += "\n[rendering]\n"
    key = "shader_compiler/shader_cache/enabled"
    rows = [line for line in text.splitlines() if not line.startswith((key + "=", key + ".web="))]
    rows.insert(rows.index("[rendering]") + 1, key + "=false")
    settings.write_text("\n".join(rows) + "\n", encoding="utf8")


def index_page(game):
    page = (PLATFORMS / "web/index.html").read_text(encoding="utf8")
    for key, value in dict(
        TITLE=html.escape(game.title),
        WIDTH=game.width,
        HEIGHT=game.height,
        RATIO_W=100 * game.width / game.height,
        RATIO_H=100 * game.height / game.width,
    ).items():
        page = page.replace("@" + key + "@", str(value))
    return page


def build_web(game):
    binary = compile_web(game)
    dest = clean_build(game.packages(WEB) / "fixed")
    source = PLATFORMS / "web"
    compact = isinstance(game, Web2D)
    if compact:
        from tools.exporters.wechat.template import ENGINE_CACHE
        from tools.exporters.wechat.template import template as verify

        verify()
        archive = ENGINE_CACHE / "godot.zip"
    else:
        archive = template("web_nothreads_release.zip")
    with zipfile.ZipFile(archive) as z:
        for name in z.namelist():
            if name.endswith((".js", ".wasm")) and "/" not in name:
                (dest / name).write_bytes(z.read(name))
    shutil.copyfile(binary, dest / "lin.wasm")
    shutil.copyfile(source / "lin_host.js", dest / "lin_host.js")
    (dest / "index.html").write_text(index_page(game), encoding="utf8")
    project = materialize(game, WEB, binary)
    if compact:
        configure_2d(project)
    shutil.copyfile(source / "export_presets.cfg", project / "export_presets.cfg")
    import_project(project, project.parent / "import.log")
    subprocess.run(
        [ENGINE, "--headless", "--path", project, "--export-pack", "Web", dest / "game.pck"],
        check=True,
        stdout=subprocess.DEVNULL,
        timeout=120,
    )
    print(dest, "Lin WASM bytes:", binary.stat().st_size)
    return dest


def serve(game, port=0):
    """Serve only this game's exported Web files, on a loopback port."""
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    folder = game.packages(WEB) / "fixed"
    if not all((folder / name).is_file() for name in ("index.html", "godot.wasm", "game.pck", "lin.wasm")):
        raise ValueError(f"Missing Web package at {folder}. Run preview without --skip-build.")
    handler = partial(SimpleHTTPRequestHandler, directory=str(folder))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(folder, flush=True)
        print(f"http://127.0.0.1:{server.server_port}/   Ctrl+C 停止服务", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
