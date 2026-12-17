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
