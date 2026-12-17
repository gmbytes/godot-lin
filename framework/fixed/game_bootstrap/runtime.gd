extends Node
## Per-game service ownership. Create once under the persistent Godot game scene.
const Backend=preload("res://framework/game_bootstrap/backend.gd")
const Manager=preload("res://framework/game_bootstrap/manager.gd")
const Store=preload("res://framework/game_state/store.gd")
const Events=preload("res://framework/game_services/events.gd")
const Log=preload("res://framework/game_services/log.gd")
const UI=preload("res://framework/game_services/ui.gd")
const Diagnostics=preload("res://framework/game_services/debugger.gd")
const Settings=preload("res://framework/game_services/settings.gd")
const Data=preload("res://framework/game_services/data.gd")
const Network=preload("res://framework/game_services/network.gd")
const Transfers=preload("res://framework/game_services/transfers.gd")
const Flow=preload("res://framework/game_services/flow.gd")
const Scenes=preload("res://framework/game_services/scenes.gd")
const Entities=preload("res://framework/game_services/entities.gd")
const Sound=preload("res://framework/game_services/sound.gd")

var bridge:=preload("res://framework/game_bootstrap/service_bridge.gd").new()
var host:=Backend.new()
var releases:=Manager.new()
var state:=Store.new()
var events:=Events.new()
var log:=Log.new()
var settings:=Settings.new()
var data:=Data.new()
var flow:=Flow.new()
var ui:=UI.new()
var diagnostics:=Diagnostics.new()
var transfers:=Transfers.new()
var network:=Network.new()
var scenes:=Scenes.new()
var entities:=Entities.new()
var sound:=Sound.new()
var testing:=false
var started:=false
var watch_root:=""
var _last_pointer:=""
var _watch_wait:=0.0
var game:=""
var updates:=preload("res://framework/game_bootstrap/updates.gd").new()
var _watch_issued:=0

func start(parent:Node, validator:=Callable()) -> bool:
    if get_parent()!=null: return false
    var args:=OS.get_cmdline_user_args()
    testing="--smoke" in args or FileAccess.file_exists("res://tests/auto.txt")
    if OS.has_feature("web"):
        var web_host:=JavaScriptBridge.get_interface("LinGame")
        if web_host==null: return false
        testing=bool(web_host.test)
    name="GameRuntime"
    parent.add_child(self)
    for service in [ui,diagnostics,transfers,network,scenes,entities,sound]:
        add_child(service)
    if not host.attach(parent) or not releases.configure(host,testing,validator): return false
    game=releases.identity.game
    if not state.open(game,testing or "--service-suite" in args) or not transfers.bind(state.directory): return false
    updates.bind(releases,transfers,state)
    settings.bind(state)
    data.bind(releases)
    bridge.bind(self)
    releases.changed.connect(_release_changed)
    diagnostics.enabled=OS.is_debug_build() or "--debug-hud" in args
    diagnostics.add_page(&"Overview",_overview)
    diagnostics.add_page(&"Log",_logs)
    diagnostics.add_page(&"Network",_network)
    ui.opened.connect(func(id): events.post(&"ui.opened",id))
    ui.closed.connect(func(id): events.post(&"ui.closed",id))
    started=true
    if host.native:
        for arg in args:
            if arg.begins_with("--watch="): watch_root=arg.trim_prefix("--watch=")
    log.info("Boot",game+"  "+releases.identity.target)
    print("LIN_GAME_READY game=",game," target=",releases.identity.target," mode=",releases.identity.mode)
    if not testing:
        RenderingServer.frame_post_draw.connect(_drawn,CONNECT_ONE_SHOT)
    return true

func _drawn():
    print("LIN_GAME_DRAWN game=",game," time_ms=",Time.get_ticks_msec())

func _release_changed(id:int):
    log.info("Version",str(id))
    events.post(&"version.changed",id)

func _overview() -> String:
    return "%s    %s\nVersion %d    %s\nFPS %d    Memory %.1f MiB\nCached %d    Delivered %d\nFlow %s    Scene %s" % [
        game,releases.identity.target,releases.active,releases.identity.mode,Engine.get_frames_per_second(),
        OS.get_static_memory_usage()/1048576.0,releases.catalog.cache.size(),events.delivered,flow.current,scenes.current]

func _logs() -> String:
    var lines:=PackedStringArray()
    for e in log.recent(11): lines.append("%d  %s  %s  %s"%[e.ms,e.level,e.area,e.message])
    return "\n".join(lines)

func _network() -> String:
    return "HTTP queued or active  %d\nWebSocket channels  %d"%[transfers.count(),network.peers.size()]

func poll_release() -> bool:
    if watch_root.is_empty(): return false
    var path:=watch_root.path_join("current.json")
    var raw:=Manager.Catalog.read_file(path,1024)
    if raw.is_empty(): return false
    var pointer:=raw.get_string_from_utf8()
    if pointer==_last_pointer: return false
    _last_pointer=pointer
    var update:=releases.selection(raw)
    if update.is_empty() or int(update.issued)<=_watch_issued: return false
    var hash_id:String=update.release
    var folder:=watch_root.path_join("updates").path_join(hash_id)
    var next:=int(update.version)
    if next!=update.version or next<0 or next>2147483647: return false
    if FileAccess.get_sha256(folder.path_join("manifest.json"))!=hash_id or not releases.mount(folder,next):
        log.info("Updates","Rejected local release")
        return false
    _watch_issued=int(update.issued)
    print("LIN_RELEASE game=",game," version=",next," sha256=",hash_id)
    return true

func _process(delta):
    if started:
        if watch_root!="":
            _watch_wait-=delta
            if _watch_wait<=0:
                _watch_wait=.35
                poll_release()
        bridge.pump()
        events.flush()
        flow.tick(delta)

func _exit_tree():
    started=false
    events.clear()
    flow.clear()
    data.clear()
    ui.clear()
    diagnostics.clear()
    network.clear()
    updates.cancel()
    transfers.clear()
    scenes.clear()
    sound.clear()
    releases.catalog.release_except("")
