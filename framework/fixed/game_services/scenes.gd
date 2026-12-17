extends Node
## Replace content under a persistent game root. Never unload the runtime or its Lin owner.
signal changed(previous:StringName,current:StringName)
var _templates:Dictionary={}
var _active:Node
var current:=&""
var _busy:=false

func register(id:StringName, scene:PackedScene) -> bool:
    if id==&"" or _templates.has(id) or scene==null or not scene.can_instantiate(): return false
    _templates[id]=scene
    return true

func switch_to(id:StringName) -> Node:
    if _busy or not _templates.has(id): return null
    if id==current and is_instance_valid(_active): return _active
    _busy=true
    var instance:Node=_templates[id].instantiate()
    if instance==null:
        _busy=false
        return null
    var old:=current
    if is_instance_valid(_active):
        remove_child(_active)
        _active.queue_free()
    _active=instance
    current=id
    add_child(instance)
    _busy=false
    changed.emit(old,current)
    return instance

func clear():
    if is_instance_valid(_active): _active.queue_free()
    _templates.clear()
    _active=null
    current=&""
