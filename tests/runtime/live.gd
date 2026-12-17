extends SceneTree
const Runtime=preload("res://framework/game_bootstrap/runtime.gd")
var checks:=0
var failed:=0
var path:=""

func check(ok:bool,message:String):
    checks+=1
    if not ok:
        failed+=1
        print("CHECK_FAILED ",message)

func done(step:int):
    var flag:=FileAccess.open(path.path_join("done"+str(step)),FileAccess.WRITE)
    flag.store_8(1)
    flag.close()

func _initialize():
    call_deferred("run")

func run():
    path=OS.get_cmdline_user_args()[-1]
    var factory:PackedScene=load(ProjectSettings.get_setting("application/run/main_scene"))
    var scene:=factory.instantiate()
    root.add_child(scene)
    var r:Runtime=scene.get_node("GameRuntime")
    scene.set_physics_process(false)
    r.set_process(false)
    r.watch_root=path.path_join("feed")
    var owner_id:=r.host.node.get_instance_id()
    var before:=r.host.snapshot()
    var spec:Dictionary=JSON.parse_string(FileAccess.get_file_as_string(path.path_join("probe.json")))
    check(r.releases.active==0 and r.host.dispatch(-3)==0,"starts on baseline")
    check(r.releases.identity.lin=="0.11.0","pinned Lin version")
    for key in ["build","game","channel","target","abi","lin","mode"]:
        var wrong:=r.releases.manifest.duplicate(true)
        wrong[key]="invalid"
        check(not r.releases.compatible(wrong),"rejected "+key+" mismatch")
    var raw:=FileAccess.get_file_as_bytes("res://packages/manifest.json")
    var sig:=FileAccess.get_file_as_bytes("res://packages/manifest.sig")
    sig[0]^=1
    check(r.releases.verify_manifest(raw,sig).is_empty(),"invalid manifest signature")
    done(0)
    for i in range(1,6):
        var end:=Time.get_ticks_msec()+35000
        while not FileAccess.file_exists(path.path_join("step"+str(i))):
            if Time.get_ticks_msec()>end:
                print("CHECK_FAILED timeout ",i)
                quit(1)
                return
            await create_timer(.05).timeout
        var ok:=r.poll_release()
        check(r.host.node.get_instance_id()==owner_id,"same Lin host")
        match i:
            1: check(ok and r.releases.active==1 and r.host.dispatch(-3)==1,"patch 1 after startup")
            2:
                check(ok and r.releases.active==2 and r.host.dispatch(-3)==2,"patch 2 cumulative")
                if not spec.is_empty():
                    var result:=r.host.snapshot(int(spec.view))
                    check(result[int(spec.index)]==spec.expected,"newly compiled function result")
                    print("LIVE_VALUE ",result[int(spec.index)])
                before=r.host.snapshot()
            3:
                check(ok and r.releases.active==2 and r.releases.data.get("resource_probe")==23,"signed data-only update")
                check(r.host.snapshot()==before and r.host.dispatch(-3)==2,"resource-only state preserved")
            4:
                check(not ok and r.releases.active==2 and r.host.dispatch(-3)==2,"corrupt update rejected")
                check(r.host.snapshot()==before and r.releases.data.get("resource_probe")==23,"prior version preserved")
            5: check(ok and r.releases.active==0 and r.host.dispatch(-3)==0,"native rollback")
        check(not r.poll_release(),"unchanged pointer skipped")
        done(i)
    print("LIVE_RESULT ","PASS" if failed==0 else "FAIL"," checks=",checks," failures=",failed)
    quit(failed)
