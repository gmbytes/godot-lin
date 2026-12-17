extends Node
## Separate volume groups without modifying OS audio or global Godot buses.
var max_voices:=12
var _gains:Dictionary={}
var _voices:Dictionary={}
var _next:=0

func gain(group:StringName,value:float):
    _gains[group]=clampf(value,0,1)
    for p:AudioStreamPlayer in _voices.values():
        if p.get_meta("group")==group: p.volume_linear=_gains[group]

func play(stream:AudioStream,group:StringName=&"effects") -> int:
    if stream==null or _voices.size()>=max_voices: return 0
    var p:=AudioStreamPlayer.new()
    p.stream=stream
    p.set_meta("group",group)
    p.volume_linear=_gains.get(group,1.0)
    add_child(p)
    _next+=1
    _voices[_next]=p
    p.finished.connect(stop.bind(_next),CONNECT_ONE_SHOT)
    p.play()
    return _next

func pause_group(group:StringName,paused:bool):
    for p:AudioStreamPlayer in _voices.values():
        if p.get_meta("group")==group: p.stream_paused=paused

func stop(id:int):
    if _voices.has(id):
        var p:AudioStreamPlayer=_voices[id]
        _voices.erase(id)
        p.stop()
        p.queue_free()

func clear():
    for id in _voices.keys(): stop(id)
