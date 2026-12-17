extends RefCounted
signal changed(key:String, value:Variant)
var _store:RefCounted
var _values:Dictionary={}

func bind(store:RefCounted):
    _store=store
    _values=store.read("settings")

func get_value(key:String, fallback:Variant=null) -> Variant:
    return _values.get(key,fallback)

func set_value(key:String, value:Variant) -> bool:
    if key.is_empty() or not typeof(value) in [TYPE_NIL,TYPE_BOOL,TYPE_INT,TYPE_FLOAT,TYPE_STRING]: return false
    var next:=_values.duplicate()
    if value==null: next.erase(key)
    else: next[key]=value
    if not _store.write("settings",next): return false
    _values=next
    changed.emit(key,value)
    return true
