extends CanvasLayer
## Game-owned scenes supply views. The framework owns modal ordering and cleanup.
signal opened(key:StringName)
signal closed(key:StringName)
var _views:Dictionary={}
var _stack:Array[StringName]=[]
var _factories:Dictionary={}

func register(key:StringName, factory:Callable) -> bool:
    if key==&"" or not factory.is_valid() or _factories.has(key): return false
    _factories[key]=factory
    return true

func top() -> StringName:
    return _stack.back() if not _stack.is_empty() else &""

func show_view(key:StringName, view:Control=null) -> Control:
    if key==&"": return null
    if _views.has(key): return _views[key]
    if view==null and _factories.has(key) and _factories[key].is_valid():
        view=_factories[key].call()
    if view==null or view.get_parent()!=null: return null
    if not _stack.is_empty(): _views[top()].hide()
    _views[key]=view
    _stack.append(key)
    add_child(view)
    view.tree_exiting.connect(_detach.bind(key,view),CONNECT_ONE_SHOT)
    view.show()
    opened.emit(key)
    return view

func _detach(key:StringName,view:Control):
    if _views.get(key)!=view: return
    _views.erase(key)
    _stack.erase(key)
    if not _stack.is_empty() and is_instance_valid(_views[top()]): _views[top()].show()
    closed.emit(key)

func close(key:StringName=&""):
    if key==&"": key=top()
    if not _views.has(key): return
    var view:Control=_views[key]
    _detach(key,view)
    view.hide()
    view.queue_free()

func clear():
    _factories.clear()
    for key in _stack.duplicate(): close(key)
