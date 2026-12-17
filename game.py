"""Run from the workspace root with python game.py --help."""

import argparse
import json
import os
import shutil
import subprocess
import sys

if __name__ == "__main__":
    sys.dont_write_bytecode = True

from tools.project import (
    BINDINGS,
    ENGINE,
    STARTER,
    WEB,
    WINDOWS,
    Game,
    MiniGame,
    Web2D,
    descriptors,
    game_path,
    show_paths,
)

TARGETS = {
    "windows": WINDOWS,
    "linux": "x86_64-linux",
    "android": "x86_64-android",
    "android-arm64": "aarch64-android",
    "web": WEB,
    "web-2d": WEB,
    "wechat": "wechat",
}
ALL_TARGETS = {**TARGETS, "ios": "aarch64-ios", "macos": "aarch64-macos"}
PREVIEWS = ("web", "web-2d", "wechat")


def create(name):
    folder = game_path(name)
    if folder.exists():
        raise FileExistsError(f"Game already exists: {folder}")
    shutil.copytree(STARTER, folder, ignore=shutil.ignore_patterns(".godot", ".lin", "__pycache__"))
    for file in ("game.json", "godot/project.godot"):
        path = folder / file
        text = path.read_text(encoding="utf8").replace("@ID@", name)
        path.write_text(text, encoding="utf8")
    print(folder)


def export(game, target, test_apk=False):
    if target == "wechat":
        from tools.exporters.wechat.exporter import export as export_wechat

        return export_wechat(game)
    if target == WEB:
        from tools.exporters.web import build_web

        return build_web(game)
    if target.endswith("-android"):
        from tools.build.pipeline import prepare_export
        from tools.exporters.android import build_android

        project = prepare_export(game, target)
        final = build_android(game, target, False, project)
        if test_apk:
            build_android(game, target, True, project)
        return final
    from tools.exporters.desktop import desktop

    return desktop(game, target)


def test(game, target, args):
    if target == WINDOWS and not args.packaged:
        from tests.platforms.desktop import native
        from tools.build.pipeline import windows

        if not args.skip_build:
            windows(game)
        native(game, args.repeat)
        return
    if not args.skip_build:
        export(game, target, True)
    if target == "wechat":
        from tools.exporters.wechat.exporter import test_client

        test_client(game)
    elif target == WEB:
        from tests.platforms import web

        web.test(game)
    elif target.endswith("-android"):
        from tests.platforms.ldplayer import Device

        ld = Device(game, target, args.index)
        ld.boot()
        if args.mode != "play":
            ld.smoke()
        if args.mode != "smoke":
            ld.play()
    else:
        from tests.platforms.desktop import packaged

        packaged(game, target)


def arguments():
    parser = argparse.ArgumentParser(description="Godot 4.8 + Lin 游戏工作区")
    sub = parser.add_subparsers(dest="command", required=True, metavar="命令")
    sub.add_parser("list", help="列出可独立运行的游戏")
    setup = sub.add_parser("setup", help="准备并校验 Godot 和 Lin，可选下载指定游戏的依赖")
    setup.add_argument("game", nargs="?", help="同时准备该游戏的固定版本上游模块")
    paths = sub.add_parser("paths", help="查看源码、构建、发布和本地验证目录")
    paths.add_argument("game", nargs="?")
    paths.add_argument("-p", "--platform", choices=ALL_TARGETS)
    verify = sub.add_parser("check", help="检查目录结构、文件命名与引用")
    verify.add_argument("--api", action="store_true", help="用本地 Godot 核对生成的绑定")
    verify.add_argument("--starter", action="store_true", help="在临时目录创建并运行一个 Windows 游戏")
    commands = {
        "new": "从模板创建新游戏",
        "build": "生成可用 Godot 打开的 Windows 工程",
        "run": "在本机启动游戏",
        "export": "构建指定平台的固定包",
        "preview": "启动本地 Web 服务，或同步微信开发者工具的导入目录",
        "test": "运行平台测试",
        "bench": "测量浏览器启动时间",
        "probe": "检查 Apple 链接、微信加载器或预置规则",
        "patch": "生成本地更新包与版本指针",
        "live": "验证运行中切换规则与回滚",
        "updates": "验证下载、验签与恢复",
        "services": "验证框架服务",
    }
    for action, help_text in commands.items():
        cmd = sub.add_parser(action, help=help_text, description=help_text)
        cmd.add_argument("game", help="examples/ 或 games/ 下的游戏 ID")
        if action in ("test", "export", "patch"):
            choices = ALL_TARGETS if action == "patch" else TARGETS
            cmd.add_argument("-p", "--platform", choices=choices, default="windows")
        if action in ("run", "test", "preview"):
            cmd.add_argument("--skip-build", action="store_true", help="复用现有构建结果")
        if action in ("bench", "test"):
            cmd.add_argument("--repeat", type=int, default=3 if action == "bench" else 1)
        if action == "patch":
            cmd.add_argument("--version", type=int)
            cmd.add_argument("--resources-only", action="store_true")
        elif action == "run":
            cmd.add_argument("--watch", action="store_true")
        elif action == "test":
            cmd.add_argument("--packaged", action="store_true", help="测试已导出的 Windows 游戏")
            cmd.add_argument("--index", type=int, default=0, help="雷电模拟器实例编号")
            cmd.add_argument("--mode", choices=("all", "play", "smoke"), default="all")
        elif action == "bench":
            cmd.add_argument("-p", "--platform", choices=(*PREVIEWS, "compare"), default="web")
        elif action == "probe":
            cmd.add_argument("-p", "--platform", choices=("ios", "macos", "wechat", "preset"), required=True)
        elif action == "preview":
            cmd.add_argument("-p", "--platform", choices=PREVIEWS, required=True)
            cmd.add_argument("--port", type=int, help="Web 预览端口，默认自动分配")
    args = parser.parse_args()
    if getattr(args, "repeat", 1) < 1:
        parser.error("--repeat 至少为 1")
    if args.command == "paths" and args.platform and not args.game:
        parser.error("指定平台时请提供游戏 ID")
    if args.command == "preview" and args.port is not None:
        if args.platform == "wechat" or not 1 <= args.port <= 65535:
            parser.error("--port 只用于 Web 预览，范围为 1 到 65535")
    return args


def main():
    args = arguments()
    action = args.command
    if action == "setup":
        from tools.dependencies import setup

        setup(Game(args.game) if args.game else None)
        return
    if action == "check":
        from tools.naming import check

        check()
        if args.api:
            subprocess.run([sys.executable, BINDINGS / "generator/generate.py", "--check"], check=True)
        if args.starter:
            from tests.starter import verify_new_game

            verify_new_game(create)
        return
    if action == "list":
        for item in descriptors():
            print(item.parent.name, json.loads(item.read_bytes())["title"], sep="\t")
        return
    if action == "new":
        create(args.game)
        return
    if action == "paths" and not args.game:
        show_paths()
        return

    platform = getattr(args, "platform", None)
    target = ALL_TARGETS.get(platform, WINDOWS)
    if platform == "web-2d":
        game = Web2D(args.game)
    elif action in ("paths", "patch") and platform == "wechat":
        game, target = MiniGame(args.game), WEB
    else:
        game = Game(args.game)

    if action == "paths":
        show_paths(game, target, platform or "windows")
    elif action == "bench":
        from tests.platforms.web import measure

        measure(game, args.repeat, platform)
    elif action == "probe":
        if platform == "wechat":
            from tools.exporters.wechat.exporter import probe
        elif platform == "preset":
            from tests.runtime.preset import probe
        else:
            from tools.exporters.apple import probe
        probe(game, platform)
    elif action == "export":
        export(game, target)
    elif action == "preview":
        if not args.skip_build:
            export(game, target)
        if platform == "wechat":
            from tools.exporters.wechat.preview import sync

            print("微信开发者工具 → 小游戏 → 导入", sync(game), sep="\n")
        else:
            from tools.exporters.web import serve

            serve(game, args.port or 0)
    elif action == "test":
        test(game, target, args)
    elif action == "patch":
        from tools.release.patch import patch

        patch(game, target, args.version, args.resources_only)
    else:
        from tools.build.pipeline import windows

        if not getattr(args, "skip_build", False):
            windows(game)
        if action == "run":
            flags = ["--", "--watch=" + (game.target(WINDOWS) / "feed").as_posix()] if args.watch else []
            subprocess.run([ENGINE, "--path", game.godot, *flags], check=True)
        elif action == "live":
            from tests.runtime.live import live

            live(game)
        elif action == "updates":
            from tests.runtime.updates import updates

            updates(game)
        elif action == "services":
            from tests.runtime.services import services

            services(game)
        elif action == "build":
            print(game.godot / "project.godot")


if __name__ == "__main__":
    if os.name == "nt" and not os.environ.get("PYTHONIOENCODING"):
        for stream in (sys.stdout, sys.stderr):
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8")
    main()
