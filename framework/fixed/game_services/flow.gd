extends RefCounted
## Reusable state machine for a game's main flow or an individual entity.
signal transitioned(previous:StringName, current:StringName)
var current:=&""
var _states:Dictionary={}
var _changing:=false
var elapsed:=0.0

func register(id:StringName, enter:Callable, leave:=Callable(), step:=Callable(), guard:=Callable()) -> bool:
    if id==&"" or _states.has(id) or not enter.is_valid(): return false
    _states[id]=[enter,leave,step,guard]
    return true

func go(id:StringName,payload:Variant=null) -> bool:
    if _changing or id==current or not _states.has(id): return false
    var next:Array=_states[id]
    if not next[0].is_valid(): return false
    _changing=true
    if next[3].is_valid() and not next[3].call(payload):
        _changing=false
        return false
    var previous:=current
    if current!=&"" and _states[current][1].is_valid(): _states[current][1].call()
    elapsed=0
    current=id
    next[0].call(payload)
    _changing=false
    transitioned.emit(previous,current)
    return true

func tick(delta:float):
    if current==&"" or _changing: return
    elapsed+=delta
    var step:Callable=_states[current][2]
    if step.is_valid(): step.call(delta)

func clear():
    _changing=true
    if current!=&"" and _states[current][1].is_valid(): _states[current][1].call()
    _states.clear()
    current=&""
    _changing=false
