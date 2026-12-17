extends SceneTree
const Runtime=preload("res://framework/game_bootstrap/runtime.gd")
var checks:=0
var failures:=0
var log:=PackedStringArray()
var received:Dictionary={}
var web:=""
var order:Array[int]=[]

func check(ok:bool,msg:String):
    checks+=1
    if not ok:
        print("CHECK_FAILED ",msg)
        failures+=1

func _initialize():
    call_deferred("run")

func record(x):
    log.append(str(x))

func record_exit():
    log.append("exit")

func tiny_scene(name_id:String) -> PackedScene:
    var n:=Node.new()
    n.name=name_id
    var packed:=PackedScene.new()
    packed.pack(n)
    n.free()
    return packed

func run():
    var factory:PackedScene=load(ProjectSettings.get_setting("application/run/main_scene"))
    var scene:=factory.instantiate()
    root.add_child(scene)
    var r:Runtime=scene.get_node("GameRuntime")
    check(r.started,"bootstrap")
    check(r.events.listen(&"test",record,true),"subscribe")
    check(not r.events.listen(&"test",record),"no duplicates")
    r.events.post(&"test",2)
    check(log.is_empty(),"deferred")
    r.events.send(&"test",1)
    r.events.flush()
    check(log==PackedStringArray(["1"]),"once")
    r.events.listen(&"outer",func(value): r.events.post(&"inner",value))
    r.events.listen(&"inner",record)
    r.events.post(&"outer",3)
    r.events.flush()
    check(log.size()==1,"defer during dispatch")
    r.events.flush()
    check(log[1]=="3","queue order")
    r.events.remove(&"inner",record)
    r.events.send(&"inner",4)
    check(log.size()==2,"unsubscribe")
    r.log.echo=false
    r.log.capacity=2
    for word in ["one","two","three"]: r.log.info("test",word)
    r.log.write(Runtime.Log.Level.TRACE,"test","hidden")
    check(r.log.recent().size()==2 and r.log.recent()[0].message=="two","log levels and capacity")
    check(r.diagnostics.page(&"Log").contains("three"),"log view")
    check(r.diagnostics.add_page(&"Custom",func(): return "yes") and r.diagnostics.page(&"Custom")=="yes","debug provider")
    r.diagnostics.remove_page(&"Custom")
    check(r.diagnostics.page(&"Custom")=="","remove debug page")
    var menu:=Control.new()
    r.ui.show_view(&"menu",menu)
    r.ui.register(&"popup",func(): return Control.new())
    var modal:=r.ui.show_view(&"popup")
    check(not menu.visible and modal.visible and r.ui.top()==&"popup","modal ordering")
    check(r.ui.show_view(&"popup")==modal,"idempotent open")
    r.ui.close()
    check(menu.visible and r.ui.top()==&"menu","focus restored")
    r.ui.close()
    check(r.ui.top()==&"","empty stack")
    check(r.data.config("missing").is_empty(),"missing config")
    check(r.data.index_rows("r",[{"id":"a","v":3},{"id":"b","v":4}]),"data table")
    check(not r.data.index_rows("r",[{"id":"a"},{"id":"a"}]) and r.data.row("r","a").v==3,"atomic duplicate rejection")
    check(r.data.put("session/hp",17) and r.data.value("session/hp")==17,"hierarchical values")
    r.data.drop("session")
    check(r.data.value("session/hp")==null,"remove subtree")
    check(not r.data.set_language("unsupported") and r.data.text("hello","fallback")=="fallback","localization fallback")
    check(r.settings.set_value("unit_test",true),"settings write")
    var settings:=Runtime.Settings.new()
    settings.bind(r.state)
    check(settings.get_value("unit_test")==true and settings.set_value("unit_test",null),"settings reload")
    check(not r.state.write("../bad",{}),"save slot traversal")
    check(r.state.write("recovery",{"coins":10}) and r.state.write("recovery",{"coins":20}),"rotate saves")
    check(r.state.read("recovery").coins==20 and r.state.read("recovery",2).is_empty(),"schema mismatch")
    var f:=FileAccess.open(r.state._path("recovery"),FileAccess.WRITE)
    f.store_string("{}")
    f.close()
    check(r.state.read("recovery").coins==10,"backup recovery")
    r.flow.register(&"boot",record,record_exit)
    r.flow.register(&"battle",record,Callable(),Callable(),func(v): return v=="ok")
    check(r.flow.go(&"boot","enter") and not r.flow.go(&"battle","bad"),"guard")
    check(r.flow.go(&"battle","ok") and log[-2]=="exit" and log[-1]=="ok","transition order")
    r.scenes.register(&"one",tiny_scene("First"))
    r.scenes.register(&"two",tiny_scene("Next"))
    var owner_id:=r.host.node.get_instance_id()
    var first:=r.scenes.switch_to(&"one")
    check(first.name=="First" and r.scenes.switch_to(&"one")==first,"scene idempotence")
    check(r.scenes.switch_to(&"unknown")==null and r.scenes.current==&"one","keep old scene")
    check(r.scenes.switch_to(&"two").name=="Next" and r.host.node.get_instance_id()==owner_id,"scene host lifetime")
    r.entities.register(&"sprite",func(): return Node2D.new(),1,func(n): n.position=Vector2.ZERO)
    var old:=r.entities.spawn(&"sprite")
    var node:=r.entities.find(old)
    node.position=Vector2(10,13)
    r.entities.despawn(old)
    var fresh:=r.entities.spawn(&"sprite")
    check(old!=fresh and r.entities.find(fresh)==node and node.position==Vector2.ZERO,"pool reset")
    check(not r.entities.despawn(old) and r.entities.find(fresh)==node,"stale handle")
    r.entities.despawn(fresh)
    var wav:=AudioStreamWAV.new()
    wav.data=PackedByteArray([0,0,0,0,0,0])
    r.sound.gain(&"effects",0.0)
    var voice:=r.sound.play(wav)
    r.sound.pause_group(&"effects",true)
    check(voice>0 and r.sound._voices[voice].stream_paused,"sound group")
    r.sound.stop(voice)
    check(r.sound._voices.is_empty(),"sound cleanup")
    await network(r)
    scene.queue_free()
    await process_frame
    await process_frame
    check(not is_instance_valid(scene) and not is_instance_valid(r),"service shutdown")
    print("SERVICES_RESULT ","PASS" if failures==0 else "FAIL"," checks=",checks," failures=",failures)
    quit(0 if failures==0 else 1)

func network(r:Runtime):
    var port:=str(OS.get_cmdline_user_args()[-1])
    var base:="http://127.0.0.1:"+port
    var url:=base+"/fixture"
    var hash:="lin-local-test".sha256_text()
    r.transfers.concurrency=1
    r.transfers.started.connect(func(id): order.append(id))
    r.transfers.finished.connect(func(id,ok,status,body,path): received[id]=[ok,status,body,path])
    check(r.transfers.fetch("file:///x")==0 and r.transfers.download(url,"../x",hash)==0,"download allowlist")
    var wrong:=r.transfers.download(url,"bad","0".repeat(64))
    var good:=r.transfers.download(url,"asset",hash,7)
    var get_id:=r.transfers.fetch(url)
    var missing:=r.transfers.fetch(base+"/missing")
    var cancelled:=r.transfers.fetch(url)
    check(r.transfers.cancel(cancelled) and not received[cancelled][0],"queued cancellation")
    r.network.connected.connect(func(id): r.network.send_text(id,"echo"))
    r.network.packet.connect(func(id,payload,text):
        if text: web=payload.get_string_from_utf8()
        r.network.close(id))
    var peer:="ws://127.0.0.1:"+port+"/socket"
    check(r.network.open(&"local",peer) and not r.network.open(&"local",peer),"channel uniqueness")
    var until:=Time.get_ticks_msec()+8000
    while (r.transfers.count()>0 or web=="") and Time.get_ticks_msec()<until: await process_frame
    check(web=="echo" and r.network.peers.is_empty(),"WebSocket round trip")
    check(not order.is_empty() and order[0]==good and r.transfers.count()==0,"queue priority")
    check(received.has(good) and received[good][0] and FileAccess.get_sha256(received[good][3])==hash,"download and verify")
    check(received.has(wrong) and not received[wrong][0] and received[wrong][3]=="","bad hash rejected")
    check(received.has(get_id) and received[get_id][2].get_string_from_utf8()=="lin-local-test","HTTP GET")
    check(received.has(missing) and not received[missing][0] and received[missing][1]==404,"HTTP error")
