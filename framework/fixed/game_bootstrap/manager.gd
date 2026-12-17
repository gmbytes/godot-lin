extends RefCounted
## A signed release is scoped to one game, one exact fixed binary and one target.
const Catalog = preload("res://framework/game_resources/catalog.gd")
const Backend = preload("res://framework/game_bootstrap/backend.gd")
const DIR := "res://addons/godot_lin/"
const BUILTIN := "res://packages/"
const MAX_PATCH := 1048576
const MAX_MANIFEST := 1048576
signal changed(version:int)
var catalog := Catalog.new()
var host: Backend
var manifest := {}
var identity := {}
var active := 0
var allows_code := false
var data: Dictionary
var _key := CryptoKey.new()
var _healthy := PackedByteArray()
var _pending := ""
var recovering:=false
var _busy := false
var _validate: Callable

func configure(backend:Backend, temporary:=false, validator:=Callable()) -> bool:
    host=backend
    _validate=validator
    var descriptor:Variant = JSON.parse_string(FileAccess.get_file_as_string(DIR+"identity.json"))
    if not descriptor is Dictionary or not str(descriptor.get("game","")).is_valid_identifier(): return false
    if descriptor.get("lin")!="0.11.0": return false
    identity=descriptor
    var target:="wasm32-none"
    var fingerprint:String
    if host.native:
        var arch:=Engine.get_architecture_name()
        target=("aarch64" if arch=="arm64" else arch)+"-"+OS.get_name().to_lower()
        var library:="game.dll" if OS.get_name()=="Windows" else "libgame.so"
        var path:=DIR+"bin/"+library
        if not FileAccess.file_exists(path):
            path=OS.get_executable_path().get_base_dir().path_join(library)
        if OS.get_name() in ["Android","iOS","macOS"]:
            fingerprint=identity.build # Library and descriptor are inside the same signed bundle.
        elif FileAccess.file_exists(path):
            fingerprint=FileAccess.get_sha256(path)
    else:
        fingerprint=str(host.bridge.build)
    if target!=identity.target or fingerprint.is_empty() or identity.build!=fingerprint: return false
    allows_code=host.native and identity.mode=="lbc" and OS.get_name() in ["Windows","Linux","Android"]
    _pending="user://"+str(identity.game)+(".test.pending" if temporary else ".pending")
    if _key.load_from_string(FileAccess.get_file_as_string(DIR+"public.txt"),true)!=OK: return false
    # Each boot begins on built-in rules. A previous failed commit cannot be auto-applied.
    recovering=FileAccess.file_exists(_pending)
    if recovering: DirAccess.remove_absolute(ProjectSettings.globalize_path(_pending))
    return mount(BUILTIN,0)

func selection(raw:PackedByteArray) -> Dictionary:
    if raw.is_empty() or raw.size()>1024: return {}
    var obj:Variant=JSON.parse_string(raw.get_string_from_utf8())
    if not obj is Dictionary or not obj.get("release") is String or not obj.get("signature") is String: return {}
    if obj.release.length()!=64 or not obj.release.is_valid_hex_number(false) or obj.signature.length()!=344: return {}
    if not obj.get("version") is float or not obj.get("issued") is float: return {}
    if obj.issued<=0 or obj.issued>9007199254740991 or obj.issued!=floorf(obj.issued): return {}
    if obj.version<0 or obj.version>2147483647 or obj.version!=floorf(obj.version): return {}
    var msg:="lin-update-v1|%s|%s|%d|%d"%[identity.build,obj.release,int(obj.version),int(obj.issued)]
    var sig:=Marshalls.base64_to_raw(obj.signature)
    if sig.size()!=256 or not Crypto.new().verify(HashingContext.HASH_SHA256,Catalog.digest(msg.to_ascii_buffer()),sig,_key): return {}
    return obj

func verify_manifest(raw:PackedByteArray, signature:PackedByteArray) -> Dictionary:
    if raw.is_empty() or raw.size()>MAX_MANIFEST or signature.size()!=256: return {}
    if not Crypto.new().verify(HashingContext.HASH_SHA256,Catalog.digest(raw),signature,_key): return {}
    var m:Variant=JSON.parse_string(raw.get_string_from_utf8())
    if not m is Dictionary or not compatible(m): return {}
    return m

func compatible(m:Dictionary) -> bool:
    if m.get("schema")!=2 or m.get("channel")!="local": return false
    for k in ["game","channel","build","target","abi","mode","lin"]:
        if m.get(k)!=identity.get(k): return false
    if not (m.get("assets") is Dictionary and m.get("profiles") is Dictionary and m.get("patches") is Dictionary): return false
    if not allows_code and not m.patches.is_empty(): return false
    if not m.profiles.has("0") or m.profiles.size()>256 or m.assets.size()>2048 or m.patches.size()>255: return false
    for id in m.assets:
        if not id is String or not Catalog.valid_entry(id,m.assets[id]): return false
    for id in m.patches:
        if not id is String or not id.is_valid_int() or int(id)<1 or int(id)>2147483647 or str(int(id))!=id: return false
        var patch:Variant=m.patches[id]
        if not patch is Dictionary or patch.get("file")!="hot/v%04d/game.lbc"%int(id): return false
        if not Catalog.valid_record(patch,MAX_PATCH): return false
        if not patch.get("functions") is float or patch.functions<1 or patch.functions!=floorf(patch.functions): return false
    for key in m.profiles:
        if not key.is_valid_int() or str(int(key))!=key or int(key)<0: return false
        var p:Variant=m.profiles[key]
        if not p is Dictionary or not p.get("data") is String or not p.data.begins_with("config/"): return false
        if not m.assets.has(p.data) or not p.has("patch") or int(p.patch)!=p.patch: return false
        if p.patch!=0 and (not allows_code or p.patch<1 or not m.patches.has(str(int(p.patch)))): return false
        if key=="0" and p.patch!=0: return false
    return true

func valid_blob(id:int, bytes:PackedByteArray) -> bool:
    return _valid_blob(manifest,id,bytes)

func _valid_blob(m:Dictionary,id:int,bytes:PackedByteArray) -> bool:
    if not allows_code or bytes.is_empty() or bytes.size()>MAX_PATCH: return false
    var entry:Variant=m.patches.get(str(id))
    if not entry is Dictionary or entry.get("file")!=("hot/v%04d/game.lbc"%id): return false
    return entry.get("functions",0)>0 and entry.get("size")==bytes.size() and entry.get("sha256")==Catalog.digest(bytes).hex_encode()

func _read_patch(id:int) -> PackedByteArray:
    return Catalog.read_file(catalog.root.path_join(("hot/v%04d/game.lbc"%id)),MAX_PATCH)

func _install(m:Dictionary,id:int,bytes:PackedByteArray) -> bool:
    if not allows_code:
        return host.dispatch(Backend.PRESET,id)>=0 and host.dispatch(Backend.ACTIVE)==0
    var p:=int(m.profiles[str(id)].patch)
    if p==0:
        return host.dispatch(Backend.REVERT)>=0 and host.dispatch(Backend.ACTIVE)==0
    return _valid_blob(m,p,bytes) and host.install(p,bytes,int(m.patches[str(p)].functions))>=0 and host.dispatch(Backend.ACTIVE)==p

func mount(root:String,id:int) -> bool:
    if _busy: return false
    var raw:=Catalog.read_file(root.path_join("manifest.json"),MAX_MANIFEST)
    var sig:=Catalog.read_file(root.path_join("manifest.sig"),256)
    var m:=verify_manifest(raw,sig)
    if m.is_empty(): return false
    var incoming:=Catalog.new()
    incoming.entries=m.assets
    incoming.root=root
    if root!=BUILTIN:
        # Complete release validation happens before any state is changed.
        for key in incoming.entries:
            if incoming.bytes(key).is_empty(): return false
    return _switch(m,incoming,id)

func select(id:int) -> bool:
    return _switch(manifest,catalog,id)

func _switch(m:Dictionary,incoming:Catalog,id:int) -> bool:
    if _busy or not m.profiles.has(str(id)): return false
    var profile:Dictionary=m.profiles[str(id)]
    var value:=incoming.load_asset(profile.data)
    if value.is_empty() or (_validate.is_valid() and not _validate.call(value)): return false
    var patch:=PackedByteArray()
    var p:=int(profile.patch)
    if p>0:
        patch=Catalog.read_file(incoming.root.path_join(("hot/v%04d/game.lbc"%p)),MAX_PATCH)
        if not _valid_blob(m,p,patch):
            if not manifest.is_empty(): incoming.release_except(manifest.profiles[str(active)].data)
            return false
    var f:=FileAccess.open(_pending,FileAccess.WRITE)
    if f==null: return false
    f.store_32(id)
    f.close()
    _busy=true
    var unchanged:=not manifest.is_empty() and allows_code and patch==_healthy and host.dispatch(Backend.ACTIVE)==p
    var ok:=unchanged or _install(m,id,patch)
    if ok:
        active=id
        _healthy=patch
        data=value
        catalog=incoming
        manifest=m
    elif not manifest.is_empty() and not _install(manifest,active,_healthy):
        host.dispatch(Backend.REVERT)
        active=0
        data=catalog.load_asset(manifest.profiles["0"].data)
        _healthy=PackedByteArray()
    if not manifest.is_empty(): catalog.release_except(manifest.profiles[str(active)].data)
    _busy=false
    DirAccess.remove_absolute(ProjectSettings.globalize_path(_pending))
    if ok: changed.emit(id)
    return ok
