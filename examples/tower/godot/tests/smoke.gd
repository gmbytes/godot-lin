extends RefCounted
## Fixed-step checkpoints for the local eight-wave example, shared by every backend.
const Host = preload("res://framework/game_bootstrap/backend.gd")
const Manager = preload("res://framework/game_bootstrap/manager.gd")
const WAVES := [
    [419,12,117,8,0], [1030,12,119,18,0], [1738,12,142,30,0], [2948,12,162,44,0],
    [3945,12,190,60,0], [4885,12,190,78,0], [6071,12,207,98,0], [7726,11,247,119,1]
]
const KILLS := [[0,135,12,6,186],[1,183,18,9,195],[2,231,25,12,207],[0,303,12,6,213]]
var checks := 0
var failures := 0

func check(ok:bool,msg:String):
    checks += 1
    if not ok:
        failures += 1
        print("TOWER_CHECK_FAILED ",msg)

func run(scene: Node):
    var host:Host = scene.host
    var releases:Manager = scene.releases
    var instance := host.node.get_instance_id()
    check(host.node.get_parent() == scene,"host attached")
    check(host.snapshot(1).size() == 288 and scene.get_node("Meadow").plots.size() == 8,"Lin map")
    check(scene.get_node("Coins").text == "180" and scene.get_node("Life").text == "12","Lin HUD")
    check(scene.frame[21+7*2] == 1 and scene.frame[21] == 0,"initial guards")
    var manifest := FileAccess.get_file_as_bytes(Manager.BUILTIN+"manifest.json")
    var signature := FileAccess.get_file_as_bytes(Manager.BUILTIN+"manifest.sig")
    check(not releases.verify_manifest(manifest,signature).is_empty(),"signed manifest")
    signature[0] ^= 1
    check(releases.verify_manifest(manifest,signature).is_empty(),"reject forged signature")
    for key in ["build","target","channel"]:
        var wrong := releases.manifest.duplicate(true)
        wrong[key] = "wrong"
        check(not releases.compatible(wrong),"reject mismatched "+key)
    check(releases.catalog.load_asset("../bloom").is_empty(),"unlisted resource")
    check(not scene.choose(3) and releases.active == 0,"unlisted rules")
    check(scene.command(30)==-6,"no implicit purchase")
    scene.items[0].pressed.emit()
    check(scene.command(30)==120 and scene.frame[21]==1 and scene.frame[11]==0,"build")
    scene.upgrade.pressed.emit()
    check(scene.frame[4]==60 and scene.frame[21]==2,"upgrade")
    check(scene.command(40)==-7 and scene.frame[4]==60,"insufficient funds")
    scene.sell.pressed.emit()
    check(scene.frame[4]==150 and scene.frame[21]==0 and scene.frame[11]==-1,"refund")
    scene.restart()
    scene.play.pressed.emit()
    scene.pause.pressed.emit()
    scene.command(11)
    check(scene.frame[18]==1 and scene.frame[1]==0,"pause")
    scene.pause.pressed.emit()
    scene.speed.pressed.emit()
    scene.command(11)
    check(scene.frame[1]==2 and scene.frame[15]==1,"speed and spawn")
    var enemies = scene.get_node("Units/Enemies")
    check(enemies.get_child_count()==scene.frame[15],"real enemy count")
    var first = enemies.get_child(0)
    var start: Vector2 = first.position
    check(first.scene_file_path=="res://view/enemy.tscn" and start==Vector2(scene.frame[77],scene.frame[78]),"enemy scene and spawn position")
    scene.command(11)
    check(enemies.get_child(0)==first and first.position!=start and first.position==Vector2(scene.frame[77],scene.frame[78]),"Lin moves the same enemy")
    scene.play.pressed.emit()
    check(scene.frame[7]>0 and scene.command(44)==-8,"skill and cooldown")
    scene.restart()
    check(not is_instance_valid(first) and enemies.get_child_count()==0,"reset releases enemy nodes")
    scene.play.pressed.emit()
    for i in 250:
        scene.command(11)
        if scene.frame[16]>0: break
    check(scene.frame[16]>0 and scene.frame[8]==0,"shot in flight")
    check(scene.choose(1),"first patch")
    for i in 30:
        scene.command(11)
        if scene.frame[8]>0: break
    check(scene.frame[8]==12 and scene.frame[13]==18,"in-flight damage captured at fire")
    scene.restart()
    check(scene.choose(2) and host.snapshot(2)==PackedInt32Array([65,4]), "v2 alone includes UI v1 and logic v2")
    check(scene.choose(0) and host.snapshot(2)==PackedInt32Array([61,1]), "rollback both modules")
    scene.play.pressed.emit()
    for i in KILLS.size():
        var row: Array = KILLS[i]
        var id:int = row[0]
        var old: PackedInt32Array = scene.frame
        scene.switches[id].pressed.emit()
        check(host.node.get_instance_id()==instance and releases.active==id,"same host and selected profile")
        check(scene.hit_radius==(61 if id==0 else 65),"cumulative touch rule")
        check(releases.catalog.cache.size()==1,"resource release")
        check(host.dispatch(Host.ACTIVE)==(id if releases.allows_code else 0),"runtime patch id")
        check(scene.frame.slice(0,13)==old.slice(0,13) and scene.frame.slice(15)==old.slice(15),"state continuity")
        if i == 1:
            if releases.allows_code:
                var blob := releases._read_patch(2)
                check(releases.valid_blob(2,blob),"valid patch")
                blob[0] ^= 1
                check(not releases.valid_blob(2,blob),"reject corrupt patch")
                var digest:String = releases.manifest.patches["2"].sha256
                releases.manifest.patches["2"].sha256 = "changed"
                check(not scene.choose(2) and host.dispatch(Host.ACTIVE)==1,"failed switch preserves active patch")
                releases.manifest.patches["2"].sha256 = digest
            else:
                check(host.dispatch(Host.APPLY)==-3,"no dynamic code")
        var victim = enemies.get_child(0) if enemies.get_child_count()>0 else null
        scene.command(50)
        check(enemies.get_child_count()==scene.frame[15] and not is_instance_valid(victim),"kill releases enemy "+str(i))
        var f:PackedInt32Array = scene.frame
        var hit := [id,f[1],f[8],f[9],f[4]]
        print("TOWER_KILL ",id," ",f[1]," ",f[8]," ",f[9]," ",f[4])
        check(hit==row and f[5]==i+1,"actual hit, income and balance "+str(hit))
        check(scene.get_node("Coins").text==str(f[4]) and scene.get_node("Kills").text==str(i+1),"HUD tracks kills")
    scene.restart()
    var old_record:=host.snapshot(3)
    check(host.dispatch(60,-1,0)==-4 and host.snapshot(3)==old_record,"invalid records rejected")
    for i in WAVES.size():
        scene.command(51)
        var f:PackedInt32Array = scene.frame
        var wave := [f[1],f[3],f[4],f[5],f[6]]
        print("TOWER_WAVE ",f[2]," ",f[1]," ",f[3]," ",f[4]," ",f[5]," ",f[6])
        check(f[2]==i+1 and wave==WAVES[i] and f[5]+f[6]==(i+1)*(i+8),"local wave "+str(i+1))
        check(scene.get_node("Wave").text==str(i+1)+" / 8" and scene.get_node("Life").text==str(f[3]),"HUD tracks waves")
    check(scene.frame[0]==2,"victory")
    var record:=host.snapshot(3)
    check(record[0]==old_record[0]+1 and record[1]>=119,"Lin result statistics")
    check(host.dispatch(61)==0 and host.snapshot(3)==record,"recorded once")
    check(scene.app.state.read("results").get("wins")==record[0],"results saved")
    scene.play.pressed.emit()
    check(scene.frame[0]==0 and scene.frame[4]==180 and scene.frame[5]==0 and scene.dialog=="","restart")
    check(host.snapshot(3)==record,"results restored on restart")
    print("TOWER_RESULT ", "PASS" if failures==0 else "FAIL", " checks=",checks," failures=",failures," code=",releases.allows_code," target=",releases.manifest.target)
    var code := 0 if failures==0 else 1
    if OS.has_feature("web"):
        # The browser runner closes the test tab. Quitting early can destroy the
        # AudioContext before Chrome finishes registering the AudioWorklet.
        scene.get_tree().paused=true
        return
    scene.get_tree().quit(code)
