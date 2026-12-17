extends RefCounted
## Only JSON data crosses a restart. A previous good snapshot survives interrupted writes.
const Catalog = preload("res://framework/game_resources/catalog.gd")
const MAX_SAVE := 1048576
var directory: String
var game: String

func open(game_id:String, testing:bool) -> bool:
    if not game_id.is_valid_identifier(): return false
    game=game_id
    directory="user://lin/"+game+("/test/" if testing else "/state/")
    return DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) == OK

func _path(slot:String) -> String:
    return ProjectSettings.globalize_path(directory+slot+".json")

func read(slot:String, schema:=1) -> Dictionary:
    if not slot.is_valid_identifier(): return {}
    for suffix in ["",".bak"]:
        var raw := Catalog.read_file(_path(slot)+suffix,MAX_SAVE)
        if raw.is_empty(): continue
        var record:Variant=JSON.parse_string(raw.get_string_from_utf8())
        if not record is Dictionary or record.get("game")!=game or record.get("schema")!=schema: continue
        var data:Variant=record.get("payload")
        if not data is String or data.sha256_text()!=record.get("checksum"): continue
        var payload:Variant=JSON.parse_string(data)
        if payload is Dictionary: return payload
    return {}

func write(slot:String, value:Dictionary, schema:=1) -> bool:
    if not slot.is_valid_identifier(): return false
    var path:=_path(slot)
    var payload:=JSON.stringify(value)
    var raw:=JSON.stringify({"game":game,"schema":schema,"payload":payload,"checksum":payload.sha256_text()}).to_utf8_buffer()
    if raw.size()>MAX_SAVE: return false
    var file:=FileAccess.open(path+".tmp",FileAccess.WRITE)
    if file==null: return false
    file.store_buffer(raw)
    file.flush()
    file.close()
    if Catalog.read_file(path+".tmp",MAX_SAVE)!=raw: return false
    if FileAccess.file_exists(path):
        if FileAccess.file_exists(path+".bak") and DirAccess.remove_absolute(path+".bak")!=OK: return false
        if DirAccess.rename_absolute(path,path+".bak")!=OK: return false
    return DirAccess.rename_absolute(path+".tmp",path)==OK
