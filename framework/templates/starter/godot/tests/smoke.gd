extends RefCounted
var failures:=0
var checks:=0

func check(ok:bool,message:String):
    checks+=1
    if not ok:
        print("CHECK_FAILED ",message)
        failures+=1

func run(scene):
    var app=scene.app
    var a:=PackedInt32Array([2,1,42,0,3,9999])
    var b:=PackedInt32Array([3,2,50,0,3,9999])
    var c:=PackedInt32Array([3,2,50,2,4,10000])
    check(app.host.snapshot(1)==a,"six base modules")
    check(app.data.table("levels") and app.data.row("levels","first").label=="Warm up","config")
    check(app.data.text("hint")=="Tap the moving star","localization")
    check(scene.get_node("Target/Core").texture!=null,"textures")
    check(app.releases.catalog.audio("audio/point")!=null,"audio")
    check(app.releases.select(1) and app.host.snapshot(1)==b,"first three modules")
    check(app.releases.select(0) and app.host.snapshot(1)==a,"revert")
    var f=app.host.snapshot()
    var hit = scene.get_node("Target/Hit")
    check(hit.pressed.get_connections().size()==1,"Lin connects pressed once")
    check(hit._has_point(hit.size/2) and not hit._has_point(Vector2.ZERO),"circular hit area")
    check(scene.get_node("Target").position==Vector2(f[0],f[1]),"position matches Lin")
    hit.pressed.emit()
    check(app.host.snapshot()[3]==2,"first hit from pressed")
    check(app.releases.select(2) and app.host.snapshot(1)==c,"cumulative v2 without v1")
    check(app.host.snapshot()[3]==2,"score retained")
    check(app.releases.manifest.profiles["2"].modules.size()==6,"all six modules")
    f=app.host.snapshot()
    check(app.host.dispatch(1,f[0],f[1])==5,"new rule")
    check(app.releases.select(0) and app.host.snapshot()[3]==5,"score survives rollback")
    check(app.host.dispatch(0)>=0 and hit.pressed.get_connections().size()==1,"reset has one connection")
    hit.pressed.emit()
    check(app.host.snapshot()[3]==2,"single delivery after reset")
    print("STARTER_RESULT ","PASS" if failures==0 else "FAIL"," checks=",checks," code=",app.releases.allows_code)
    if OS.has_feature("web"):
        # The browser runner closes the test tab. Quitting early can destroy the
        # AudioContext before Chrome finishes registering the AudioWorklet.
        scene.get_tree().paused=true
        return
    # Finish queued audio before shutting down the playback thread.
    scene.get_tree().create_timer(.4).timeout.connect(scene.get_tree().quit.bind(failures))
