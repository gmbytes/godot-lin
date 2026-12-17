extends RefCounted
## Logical resources are immutable files on a signed allowlist. No scripts or scenes are loaded.
const LIMIT := 16*1024*1024
const FORMATS := {"config":["json"], "localization":["json"], "textures":["png","webp","jpg"], "audio":["wav"]}
var root := "res://packages/"
var entries: Dictionary
var cache := {}

static func digest(bytes: PackedByteArray) -> PackedByteArray:
    var ctx := HashingContext.new()
    ctx.start(HashingContext.HASH_SHA256)
    ctx.update(bytes)
    return ctx.finish()

static func read_file(path:String,limit:int) -> PackedByteArray:
    var f := FileAccess.open(path,FileAccess.READ)
    if f == null or f.get_length() < 1 or f.get_length() > limit: return PackedByteArray()
    return f.get_buffer(f.get_length())

static func valid_record(entry:Variant,limit:int) -> bool:
    if not entry is Dictionary or not entry.get("size") is float or not entry.get("sha256") is String: return false
    if entry.size<=0 or entry.size>limit or floorf(entry.size)!=entry.size: return false
    return entry.sha256.length()==64 and entry.sha256.is_valid_hex_number(false)

static func valid_entry(id:String,entry:Variant) -> bool:
    if not entry is Dictionary or not entry.get("file") is String: return false
    var path:String=entry.file
    var group:=id.get_slice("/",0)
    if not FORMATS.has(group) or not path.get_extension() in FORMATS[group]: return false
    if path.get_basename()!=id or id.length()>256 or not id.contains("/"): return false
    for part in id.split("/"):
        if not part.is_valid_ascii_identifier(): return false
    return valid_record(entry,262144 if path.ends_with(".json") else LIMIT)

func bytes(id: String) -> PackedByteArray:
    var e:Variant = entries.get(id)
    if not valid_entry(id,e): return PackedByteArray()
    var name:String = e.file
    var limit := 262144 if name.ends_with(".json") else LIMIT
    var raw := read_file(root.path_join("resources/"+name)+(".bin" if root.begins_with("res://") else ""),limit)
    if raw.is_empty() or raw.size()!=e.get("size") or digest(raw).hex_encode()!=e.get("sha256"):
        return PackedByteArray()
    return raw

func load_asset(id:String) -> Dictionary:
    if not id.get_slice("/",0) in ["config","localization"]: return {}
    if cache.has(id): return cache[id]
    var raw := bytes(id)
    if raw.is_empty(): return {}
    var value:Variant = JSON.parse_string(raw.get_string_from_utf8())
    if not value is Dictionary: return {}
    value.make_read_only()
    cache[id] = value
    return value

func texture(id:String) -> Texture2D:
    if not id.begins_with("textures/"): return null
    if cache.has(id): return cache[id]
    var raw := bytes(id)
    if raw.is_empty(): return null
    var image := Image.new()
    var err := FAILED
    match entries[id].file.get_extension():
        "png": err = image.load_png_from_buffer(raw)
        "jpg": err = image.load_jpg_from_buffer(raw)
        "webp": err = image.load_webp_from_buffer(raw)
    if err!=OK: return null
    cache[id] = ImageTexture.create_from_image(image)
    return cache[id]

func audio(id:String) -> AudioStream:
    if not id.begins_with("audio/"): return null
    if cache.has(id): return cache[id]
    var raw := bytes(id)
    if raw.is_empty(): return null
    var result := AudioStreamWAV.load_from_buffer(raw)
    if result!=null: cache[id]=result
    return result

func release_except(id:String):
    for key in cache.keys():
        if key!=id: cache.erase(key)
