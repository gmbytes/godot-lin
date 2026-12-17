extends Node
## Reusable scene instances. A monotonically increasing handle prevents a stale despawn.
signal spawned(id:int,kind:StringName)
signal despawned(id:int,kind:StringName)
var _kinds:Dictionary={}
var _live:Dictionary={}
var _next:=0

func register(kind:StringName, create:Callable, capacity:=16, reset:=Callable()) -> bool:
    if kind==&"" or _kinds.has(kind) or not create.is_valid() or capacity<0: return false
    _kinds[kind]={"factory":create,"max":capacity,"pool":[],"reset":reset}
    return true

func spawn(kind:StringName, parent:Node=null) -> int:
    if not _kinds.has(kind): return 0
    var k:Dictionary=_kinds[kind]
    var actor:Node
    while not k.pool.is_empty() and not is_instance_valid(actor):
        actor=k.pool.pop_back()
    if not is_instance_valid(actor) and k.factory.is_valid(): actor=k.factory.call()
    if not is_instance_valid(actor) or actor.get_parent()!=null: return 0
    _next+=1
    var id:=_next
    _live[id]=[kind,actor]
    (self if parent==null else parent).add_child(actor)
    spawned.emit(id,kind)
    return id

func find(id:int) -> Node:
    if not _live.has(id) or not is_instance_valid(_live[id][1]): return null
    return _live[id][1]

func despawn(id:int) -> bool:
    if not _live.has(id): return false
    var kind:StringName=_live[id][0]
    var actor:=find(id)
    _live.erase(id)
    if actor!=null:
        if actor.get_parent()!=null: actor.get_parent().remove_child(actor)
        var k:Dictionary=_kinds[kind]
        if k.reset.is_valid(): k.reset.call(actor)
        if k.pool.size()<k.max and not actor.is_queued_for_deletion(): k.pool.append(actor)
        else: actor.queue_free()
    despawned.emit(id,kind)
    return true

func clear():
    for id in _live.keys(): despawn(id)
    for item in _kinds.values():
        for actor in item.pool:
            if is_instance_valid(actor): actor.free()
    _kinds.clear()

func _exit_tree():
    clear()
