extends RefCounted
## Configuration, keyed tables and localization share one catalog and release lifetime.
var _releases:RefCounted
var _tables:Dictionary={}
var _locale:Dictionary={}
var language:=""
var _fallback:=""
var _values:Dictionary={}

func bind(releases:RefCounted):
    _releases=releases
    _releases.changed.connect(_on_changed)

func _on_changed(_version:int):
    _tables.clear()
    if language!="":
        var previous:=language
        language=""
        _locale={}
        set_language(previous,_fallback)

func config(id:String) -> Dictionary:
    return _releases.catalog.load_asset("config/"+id)

func table(id:String, key:="id") -> bool:
    var data:=config(id)
    if not data.get("rows") is Array: return false
    return index_rows(id,data.rows,key)

func index_rows(id:String,rows:Array,key:="id") -> bool:
    var index:={}
    for row:Variant in rows:
        if not row is Dictionary or not row.has(key): return false
        var value:=str(row[key])
        if value.is_empty() or index.has(value): return false
        index[value]=row.duplicate(true)
    _tables[id]=index
    return true

func row(id:String,key:Variant) -> Dictionary:
    return _tables.get(id,{}).get(str(key),{}).duplicate(true)

func set_language(id:String, fallback:="") -> bool:
    var base:Dictionary={}
    if not fallback.is_empty(): base=_releases.catalog.load_asset("localization/"+fallback).duplicate()
    var strings:Dictionary=_releases.catalog.load_asset("localization/"+id)
    if strings.is_empty() and base.is_empty(): return false
    base.merge(strings,true)
    _locale=base
    language=id
    _fallback=fallback
    return true

func text(key:String, default:="") -> String:
    return str(_locale.get(key,key if default.is_empty() else default))

func put(path:String,value:Variant) -> bool:
    if path.is_empty() or path.contains("..") or path.begins_with("/") or path.ends_with("/"): return false
    _values[path]=value
    return true

func value(path:String, default:Variant=null) -> Variant:
    return _values.get(path,default)

func drop(path:String):
    for k:String in _values.keys():
        if k==path or k.begins_with(path+"/"): _values.erase(k)

func clear():
    if _releases!=null and _releases.changed.is_connected(_on_changed): _releases.changed.disconnect(_on_changed)
    _releases=null
    _tables.clear()
    _values.clear()
    _locale.clear()
