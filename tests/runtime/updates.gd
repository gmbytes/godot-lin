extends SceneTree
## The local fixture provides independent signed releases and deliberately broken variants.
const Runtime=preload("res://framework/game_bootstrap/runtime.gd")
var checks:=0
var failed:=0
var result:=false

func check(ok:bool,label:String):
    checks+=1
    if not ok:
        failed+=1
        print("CHECK_FAILED ",label)

func _initialize():
    call_deferred("run")

func request_cancel(runtime:Runtime,url:String):
    result=await runtime.updates.sync(url)

func run():
    var args:=OS.get_cmdline_user_args()
    var base:=args[-3]
    var save_dir:=args[-2]
    var phase:=args[-1]
    var scene:Node=load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(scene)
    scene.set_physics_process(false)
    var app:Runtime=scene.get_node("GameRuntime")
    app.set_process(false)
    var m:=app.releases
    var u:=app.updates
    var host:=app.host
    app.state.directory=save_dir+"/"
    u.bind(m,app.transfers,app.state)
    var original:=host.node.get_instance_id()
    check(m.active==0 and host.dispatch(-3)==0,"began with built-in code")
    if phase=="first":
        check(not u.restore(),"no previous checkpoint")
        check(not await u.sync("http://invalid.example") and u.failure=="url","reject plaintext remote")
        check(not await u.sync(base+"/invalid") and u.failure=="selection","tampered version")
        request_cancel(app,base+"/good")
        check(u.busy and not await u.sync(base+"/good"),"one in-flight request")
        u.cancel()
        check(not u.busy and not result and u.failure=="cancelled","download cancelled")
        check(not await u.sync(base+"/signature") and u.failure=="signature","altered RSA signature")
        check(not await u.sync(base+"/broken") and u.failure=="payload","bad payload")
        check(not await u.sync(base+"/interrupted") and u.failure=="payload","unavailable asset")
        check(m.active==0 and not u.restore(),"partial download never committed")
        check(await u.sync(base+"/good"),"complete signed release "+u.failure)
        check(m.active==2 and host.dispatch(-3)==2 and m.data.has("download_probe"),"activated v2")
        var before:=host.snapshot()
        check(not await u.sync(base+"/old") and u.failure=="stale","replayed old selection blocked")
        check(not await u.sync(base+"/good") and u.failure=="stale","duplicate selection blocked")
        check(host.snapshot()==before and m.active==2,"state retained")
    else:
        m.recovering=true
        check(not u.restore() and m.active==0,"crash marker skips cache")
        m.recovering=false
        check(u.restore() and m.active==2 and host.dispatch(-3)==2,"restore verified cache offline")
        check(not await u.sync(base+"/old") and u.failure=="stale","replay after restart")
        check(await u.sync(base+"/rollback"),"new authenticated rollback "+u.failure)
        check(m.active==0 and host.dispatch(-3)==0,"restored fixed implementation")
    check(host.node.get_instance_id()==original and app.transfers.count()==0,"same host, empty queue")
    print("DOWNLOAD_RESULT ","PASS" if failed==0 else "FAIL"," phase=",phase," checks=",checks," failures=",failed)
    quit(failed)
