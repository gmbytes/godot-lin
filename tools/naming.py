"""Check the source tree, case-sensitive Godot references and local documentation."""

import ast
import json
import re
from pathlib import Path

from tools.project import (
    EXAMPLES,
    FIXED,
    GAMES,
    GENERATED_DIRS,
    GROUPS,
    MARK,
    MODULES,
    PLATFORMS,
    ROOT,
    SOURCE_DIRS,
    SOURCE_FILES,
    STARTER,
    WORKSPACE_FILE,
    Game,
    descriptors,
)

WORD = r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*"
DIRECTORY = re.compile(WORD)
FILE = re.compile(WORD + r"(?:\.[a-z0-9]+)+")
REQUIRED = (
    "game.json",
    "fixed/game_bootstrap/main.lin",
    "fixed/game_state/state.lin",
    "fixed/game_rules_base",
    "godot/main.tscn",
    "godot/main.gd",
    "godot/project.godot",
    "godot/tests/smoke.gd",
    *("hot/" + module for module in MODULES),
    *("resources/" + group for group in GROUPS),
)
STARTER_PROJECT = (STARTER / "godot").relative_to(ROOT)


def editor_root(relative):
    """Project root relative to the workspace, including for a game whose ID is 'godot'."""
    parts = relative.parts
    if len(parts) >= 3 and parts[0] in ("games", "examples") and parts[2] == "godot":
        return Path(*parts[:3])
    if relative.is_relative_to(STARTER_PROJECT):
        return STARTER_PROJECT
    return None


def ignored(relative):
    if any(part in (".godot", "__pycache__", ".lin") for part in relative.parts):
        return True
    editor = editor_root(relative)
    return editor is not None and any(relative.is_relative_to(editor / item) for item in GENERATED_DIRS)


def local_links(file):
    """Only inspect relative Markdown links. Optional game examples may be removed."""
    text = file.read_text(encoding="utf8")
    for link in re.findall(r"\[[^]]*]\(([^)\s]+)\)", text):
        link = link.partition("#")[0]
        if not link or ":" in link or link.startswith("/"):
            continue
        path = (file.parent / link).resolve()
        if path.is_relative_to(EXAMPLES):
            parts = path.relative_to(EXAMPLES).parts
            if len(parts) > 1 and not (EXAMPLES / parts[0]).exists():
                continue
        if not path.is_relative_to(ROOT) or not path.exists():
            yield f"broken link {file.relative_to(ROOT)} -> {link}"


def references(file, relative):
    folder = editor_root(relative)
    if folder is None or file.suffix not in (".gd", ".tscn", ".godot", ".tres"):
        return
    refs = re.findall(r'"res://([^"]+\.(?:gd|tscn|ttf|tres))"', file.read_text(encoding="utf8"))
    for ref in refs:
        path = FIXED / ref[10:] if ref.startswith("framework/") else ROOT / folder / ref
        if not path.is_file() or path.resolve().parts != path.parts:
            yield f"case or path mismatch {relative} -> {ref}"


def check_game(folder, packages):
    if folder.parent in (GAMES, EXAMPLES):
        cfg = Game(folder.name)
        if cfg.product != folder.name:
            yield "product must equal game id " + folder.name
        if cfg.android_id in packages:
            yield "duplicate Android id " + cfg.android_id
        packages.add(cfg.android_id)
    for item in REQUIRED:
        path = folder / item
        if not (path.is_file() if path.suffix else path.is_dir()):
            yield f"{folder.name} missing {item}"
    for item in GENERATED_DIRS:
        dest = folder / "godot" / item
        if dest.exists() and (folder == STARTER or not (dest / MARK).is_file() or dest.resolve() != dest):
            yield f"expected only generated editor files at {dest.relative_to(ROOT)}"


def check():
    issues = []
    seen = set()
    for name in SOURCE_FILES:
        if not (ROOT / name).is_file():
            issues.append("missing source file " + name)
    for path in [
        *(ROOT / name for name in SOURCE_DIRS if name not in ("games", "examples")),
        FIXED,
        PLATFORMS,
        STARTER,
        ROOT / "tools/build",
        ROOT / "tools/exporters",
        ROOT / "tools/release",
        ROOT / "tests/runtime",
        ROOT / "tests/platforms",
    ]:
        if not path.is_dir() or path.resolve().parts != path.parts:
            issues.append(f"missing or incorrectly named directory {path.relative_to(ROOT)}")
    for name in ("platform", "templates"):
        if (ROOT / name).exists():
            issues.append(f"obsolete {name}/ at the workspace root. Use framework/ instead.")
    for entry in ROOT.iterdir():
        if entry.name.startswith(".") or entry.name in (
            "LICENSE",
            "README.md",
            "engine",
            "data",
            "artifacts",
            "__pycache__",
            WORKSPACE_FILE,
        ):
            continue
        rule = DIRECTORY if entry.is_dir() else FILE
        if not rule.fullmatch(entry.name) or entry.is_reserved():
            issues.append("expected lower_snake_case " + entry.name)
    ast.parse((ROOT / "game.py").read_text(encoding="utf8"), filename="game.py")
    json.loads((ROOT / WORKSPACE_FILE).read_bytes())
    for name in SOURCE_FILES:
        if name.endswith(".md"):
            issues.extend(local_links(ROOT / name))
    for top in SOURCE_DIRS:
        for entry in (ROOT / top).rglob("*"):
            relative = entry.relative_to(ROOT)
            if ignored(relative):
                continue
            key = relative.as_posix().casefold()
            if key in seen:
                issues.append("case conflict " + str(relative))
            seen.add(key)
            if entry.name == ".keep":
                continue
            grammar = DIRECTORY if entry.is_dir() else FILE
            package = top in ("tools", "tests") and entry.name == "__init__.py" and entry.is_file()
            if not package and (not grammar.fullmatch(entry.name) or entry.is_reserved()):
                issues.append("expected lower_snake_case " + str(relative))
            if not entry.is_file():
                continue
            if entry.suffix == ".py":
                ast.parse(entry.read_text(encoding="utf8"), filename=str(relative))
            if entry.suffix == ".md":
                issues.extend(local_links(entry))
            if entry.suffix == ".lin" and relative.parent.parent.name == "hot":
                version = re.fullmatch(r"v([0-9]{4,10})", entry.stem)
                if not version or int(version[1]) == 0 or entry.stem != f"v{int(version[1]):04d}":
                    issues.append("expected v0001.lin " + str(relative))
            issues.extend(references(entry, relative))
    packages = set()
    for descriptor in [*descriptors(), STARTER / "game.json"]:
        issues.extend(check_game(descriptor.parent, packages))
    if issues:
        raise ValueError("\n".join(issues))
    print(f"PASS layout, naming and links: {len(seen)} paths, {len(packages)} project(s) and starter")
