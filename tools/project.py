"""Game descriptors and bounded, disposable build paths. No default game or global selection."""

import json
import re
import shutil
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GAMES = ROOT / "games"
EXAMPLES = ROOT / "examples"
THIRDPART = ROOT / "thirdpart"
DEPENDENCIES = json.loads((THIRDPART / "dependencies.json").read_bytes())
SOURCES = THIRDPART / "sources"
TEMPLATES = THIRDPART / "templates"
SOURCE_DIRS = ("docs", "examples", "framework", "games", "tests", "tools")
WORKSPACE_FILE = "godot_lin.code-workspace"
SOURCE_FILES = (
    ".gitignore",
    ".gitattributes",
    "LICENSE",
    "README.md",
    "game.py",
    "setup.cmd",
    "requirements.txt",
    WORKSPACE_FILE,
    "thirdpart/README.md",
    "thirdpart/dependencies.json",
    "thirdpart/requirements.txt",
)
FRAMEWORK = ROOT / "framework"
FIXED = FRAMEWORK / "fixed"
PLATFORMS = FRAMEWORK / "platforms"
STARTER = FRAMEWORK / "templates/starter"
BINDINGS = FIXED / "godot_lin"
OUT = ROOT / "artifacts"
DIST = OUT / "dist"
TOOLCHAINS = THIRDPART / "toolchains"
CACHE = OUT / "cache"
DOWNLOADS = THIRDPART / "downloads"
ANDROID_KEY = OUT / "keys/local-test.keystore"
if not ANDROID_KEY.is_file() and (OUT / "local-test.keystore").is_file():
    ANDROID_KEY = OUT / "local-test.keystore"
WECHAT_PROJECTS = OUT / "devtools/wechat"
WECHAT_TARGET = "wechat_wasm32"
ENGINE = THIRDPART / "godot" / ("Godot_v" + DEPENDENCIES["godot"]["version"] + "_win64_console.exe")
MODULES = ("game_logic", "game_battle", "game_ui", "game_skill", "game_ai", "game_hot_fix")
GROUPS = ("config", "textures", "audio", "localization")
LIN_VERSION = DEPENDENCIES["lin"]["version"]
WINDOWS = "x86_64-windows"
WEB = "wasm32-none"
TARGETS = (WINDOWS, WEB, "x86_64-linux", "x86_64-android", "aarch64-android", "aarch64-ios", "aarch64-macos")
NAME = re.compile(r"(?=.{1,48}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*")
MARK = ".lin_generated"
GENERATED_DIRS = ("framework", "packages", "addons/godot_lin")


def game_path(name):
    if not NAME.fullmatch(name) or Path(name).is_reserved():
        raise ValueError("Game id must be a lowercase identifier")
    folders = [root / name for root in (GAMES, EXAMPLES)]
    for folder in folders:
        if folder.resolve() != folder.absolute() or folder.is_symlink() or folder.is_junction():
            raise ValueError("Game folder must be under games/ or examples/")
    existing = [p for p in folders if p.exists()]
    if len(existing) > 1:
        raise ValueError(f"Duplicate game ID in games/ and examples/: {name}")
    return existing[0] if existing else folders[0]


def descriptors():
    """Examples are read from examples/. New user games are created under games/."""
    for item in sorted(
        (*EXAMPLES.glob("*/game.json"), *GAMES.glob("*/game.json")), key=lambda p: p.parent.name
    ):
        game_path(item.parent.name)
        yield item


def clean_build(folder):
    resolved = folder.resolve()
    base = (OUT / "games").resolve()
    if (
        not resolved.is_relative_to(base)
        or len(resolved.relative_to(base).parts) < 3
        or folder.is_symlink()
        or folder.absolute() != resolved
        or base.parent != OUT.resolve()
    ):
        raise ValueError("Unsafe build directory: " + str(folder))
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    return folder


def generated(root, name):
    if name not in GENERATED_DIRS:
        raise ValueError(name)
    path = root / name
    if (
        path.is_symlink()
        or path.absolute() != path.resolve()
        or not path.resolve().is_relative_to(root.resolve())
    ):
        raise ValueError(path)
    if path.exists():
        if not (path / MARK).is_file():
            raise ValueError(f"Refusing to replace unmarked project files: {path}")
        shutil.rmtree(path)
    path.mkdir(parents=True)
    (path / MARK).write_text("Auto-generated. Edit framework/ or the game's source folders instead.\n")
    return path


@dataclass
class Game:
    id: str

    def __post_init__(self):
        self.path = game_path(self.id)
        cfg = json.loads((self.path / "game.json").read_bytes())
        self.title = cfg["title"]
        self.product = cfg.get("product", self.id)
        self.android_id = cfg["android_id"]
        self.profiles = cfg["profiles"]
        self.internet = cfg.get("internet", False) is True
        self.godot = self.path / "godot"
        self.output = OUT / "games" / self.id
        self.key_dir = OUT / "keys/games" / self.id
        legacy_keys = self.output / "keys"
        if (
            not (self.key_dir / "dev_signing_key.pem").is_file()
            and (legacy_keys / "dev_signing_key.pem").is_file()
        ):
            self.key_dir = legacy_keys
        if not re.fullmatch(r"[a-z][a-z0-9_]{0,47}", self.product) or Path(self.product).is_reserved():
            raise ValueError("Invalid product file name")
        if not re.fullmatch(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+", self.android_id):
            raise ValueError("Invalid Android id")
        if not self.title or any(c in self.title for c in '"\\\r\n'):
            raise ValueError("Invalid title")
        if not self.profiles or self.profiles[0]["version"] != 0:
            raise ValueError("Profile 0 must be the baseline")
        versions = [p["version"] for p in self.profiles]
        if versions != sorted(set(versions)) or any(
            type(v) is not int or v < 0 or v > 2147483647 for v in versions
        ):
            raise ValueError("Versions must increase, starting at 0")
        for item in self.profiles:
            if not NAME.fullmatch(item["data"]):
                raise ValueError("Expected a config asset id")
        settings = (self.godot / "project.godot").read_text(encoding="utf8")
        self.width, self.height = [
            int(re.search(r"window/size/viewport_" + name + r"=(\d+)", settings)[1])
            for name in ("width", "height")
        ]

    def target(self, target):
        if target not in TARGETS:
            raise ValueError(target)
        arch, platform = target.split("-")
        return self.output / ("web_wasm32" if target == WEB else platform + "_" + arch)

    def packages(self, target):
        return self.target(target) / "packages"

    @property
    def versions(self):
        return [p["version"] for p in self.profiles]


class Web2D(Game):
    """Compact Web export, using the same backend as standard Web."""

    def target(self, target):
        if target != WEB:
            raise ValueError("Web 2D requires the WASM backend")
        return self.output / "web_2d_wasm32"


class MiniGame(Game):
    """The WeChat host has its own project output and the shared WASM backend."""

    def target(self, target):
        if target != WEB:
            raise ValueError("WeChat requires the WASM backend")
        return self.output / WECHAT_TARGET


def show_paths(game=None, target=WINDOWS, platform="windows"):
    """Print the actual locations computed by the build system without building."""
    if game is None:
        paths = [
            ("示例工程", EXAMPLES),
            ("自建游戏", GAMES),
            ("外部依赖", THIRDPART),
            ("共用框架", FIXED),
            ("平台适配", PLATFORMS),
            ("建项模板", STARTER),
            ("构建工具", ROOT / "tools"),
            ("通用测试", ROOT / "tests"),
            ("工程手册", ROOT / "docs"),
            ("构建输出", OUT / "games"),
            ("微信验证", WECHAT_PROJECTS),
            ("交付目录", DIST),
        ]
    else:
        build = game.target(target)
        print(f"{game.id}  /  {platform}")
        paths = [
            ("游戏配置", game.path / "game.json"),
            ("固定逻辑", game.path / "fixed"),
            ("规则补丁", game.path / "hot"),
            ("游戏资源", game.path / "resources"),
            ("场景工程", game.godot / "project.godot"),
            ("平台输出", build),
            ("固定包  ", build / "packages/fixed"),
            ("更新源  ", build / "feed"),
        ]
        if platform == "wechat":
            paths.append(("微信导入", WECHAT_PROJECTS / game.id))
        paths.append(("交付目录", DIST))
    for label, path in paths:
        print(f"{label}  {path}" + ("" if path.exists() else "  [未生成]"))
