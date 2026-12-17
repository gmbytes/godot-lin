"""Rebuild a minimal Lin-enabled Release project without touching the authored games."""

import json

import game as workspace
from tests.empty_sizes import ID, put, run_targets
from tools import project
from tools.project import STARTER, WEB, Game, Web2D


def create():
    folder = project.GAMES / ID
    if not folder.exists():
        if (project.OUT / "games" / ID).exists():
            raise ValueError("Output exists without matching probe sources")
        folder.mkdir(parents=True)
    for sub in [*("resources/" + x for x in project.GROUPS), *("hot/" + x for x in project.MODULES)]:
        (folder / sub).mkdir(parents=True, exist_ok=True)
    cfg = json.loads((STARTER / "game.json").read_text(encoding="utf8").replace("@ID@", ID))
    cfg["profiles"] = [dict(version=0, data="base")]
    put(folder, "game.json", json.dumps(cfg, indent=2))
    put(folder, "resources/config/base.json", '{"base":true}')
    put(folder, "fixed/game_rules_base/game_logic.lin", "pub fun InitialValue() -> I64 { 0 }")
    put(folder, "fixed/game_state/state.lin", "struct Game { value: I64 = 0 }")
    put(
        folder,
        "fixed/game_bootstrap/main.lin",
        """
import godot
import rules

fun NewGame(root: godot.Node) -> ^Game {
    box Game{ value: rules.InitialValue() }
}

fun OnCommand(g: ^Game, op: I64, a: I64, b: I64) -> I64 {
    g.value
}

fun ReadView(g: ^Game, kind: I64) -> List[I32] {
    let values: List[I32] = []
    values.Push(g.value as I32)
    values
}
""",
    )
    put(
        folder,
        "godot/project.godot",
        (STARTER / "godot/project.godot").read_text(encoding="utf8").replace("@ID@", ID),
    )
    put(
        folder,
        "godot/main.tscn",
        """
[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script=ExtResource("1")
""",
    )
    put(
        folder,
        "godot/main.gd",
        """
extends Node
var runtime := preload("res://framework/game_bootstrap/runtime.gd").new()
func _ready():
    if not runtime.start(self) or runtime.host.snapshot() != PackedInt32Array([0]):
        push_error("EMPTY_INIT_FAILED")
        get_tree().quit(1)
        return
    if runtime.testing:
        if OS.has_feature("web"):
            await RenderingServer.frame_post_draw
        print("EMPTY_RESULT PASS code=",runtime.releases.allows_code)
        if not OS.has_feature("web"):
            get_tree().quit()
""",
    )
    return Game(ID)


def perform(arg):
    from tests.platforms import desktop as platforms
    from tests.platforms import web
    from tools.exporters import apple
    from tools.exporters.wechat import exporter as wechat

    g = create()
    if arg in ("ios", "macos"):
        apple.probe(g, arg)
        return
    key = workspace.TARGETS[arg]
    if arg == "web-2d":
        g = Web2D(ID)
    workspace.export(g, key)
    if arg in ("windows", "linux"):
        platforms.packaged(g, key)
    elif key == WEB:
        web.test(g)
    elif key == "wechat":
        wechat.test_client(g)


if __name__ == "__main__":
    run_targets(perform, workspace.ALL_TARGETS)
