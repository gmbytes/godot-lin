extends RefCounted
## Pull only signed releases. Files become visible to gameplay together at Manager.mount.
const Manager=preload("res://framework/game_bootstrap/manager.gd")
const Catalog=preload("res://framework/game_resources/catalog.gd")
const Transfers=preload("res://framework/game_services/transfers.gd")
const Network=preload("res://framework/game_services/network.gd")
const Store=preload("res://framework/game_state/store.gd")
const LIMIT:=64*1024*1024
const SLOT:="_lin_release"
signal progress(files:int,total:int)
var busy:=false
var failure:=""
var _manager:Manager
var _http:Transfers
var _store:Store
var _directory:=""
var _request:=0
var _cancelled:=false
var _highest:=0

func bind(manager:Manager,transfers:Transfers,state:Store):
    _manager=manager
    _http=transfers
    _store=state
    _directory=ProjectSettings.globalize_path(state.directory.path_join("updates"))
    _highest=int(_last().get("issued",0))

func _last() -> Dictionary:
    var raw:Variant=_store.read(SLOT).get("pointer")
    if not raw is String: return {}
    return _manager.selection(raw.to_utf8_buffer())

func _fail(reason:String) -> bool:
    failure="cancelled" if _cancelled else reason
    return false

func restore() -> bool:
    if busy or _manager.recovering: return false
    var saved:=_last()
    if saved.is_empty() or int(saved.issued)<_highest: return false
    var folder:=_directory.path_join(saved.release)
    if FileAccess.get_sha256(folder.path_join("manifest.json"))!=saved.release: return false
    return _manager.mount(folder,int(saved.version))

func cancel():
    if not busy: return
    _cancelled=true
    if _request>0: _http.cancel(_request)

func _fetch_bytes(url:String,limit:int) -> PackedByteArray:
    if _cancelled: return PackedByteArray()
    _request=_http.fetch_bytes(url,limit,10)
    if _request==0: return PackedByteArray()
    while true:
        var result:Array=await _http.finished
        if result[0]!=_request: continue
        _request=0
        if _cancelled or not result[1] or result[2]!=200: return PackedByteArray()
        return result[3]
    return PackedByteArray()

func _put(path:String,raw:PackedByteArray) -> bool:
    if DirAccess.make_dir_recursive_absolute(path.get_base_dir())!=OK: return false
    var part:=path+".part"
    var f:=FileAccess.open(part,FileAccess.WRITE)
    if f==null: return false
    f.store_buffer(raw)
    f.flush()
    f.close()
    if Catalog.read_file(part,raw.size())!=raw: return false
    return DirAccess.rename_absolute(part,path)==OK

func sync(base:String) -> bool:
    if busy: return false
    _cancelled=false
    failure=""
    if not Network.valid_url(base) or base.contains("?") or base.contains("#"): return _fail("url")
    busy=true
    var result:=await _sync(base.trim_suffix("/"))
    busy=false
    return result

func _sync(base:String) -> bool:
    var raw:=await _fetch_bytes(base+"/current.json",1024)
    var p:=_manager.selection(raw)
    if p.is_empty(): return _fail("selection")
    if int(p.issued)<=_highest: return _fail("stale")
    var prefix:=base+"/updates/"+str(p.release)+"/"
    var folder:=_directory.path_join(p.release)
    var manifest:=await _fetch_bytes(prefix+"manifest.json",Manager.MAX_MANIFEST)
    if manifest.is_empty() or Catalog.digest(manifest).hex_encode()!=p.release: return _fail("manifest")
    var signature:=await _fetch_bytes(prefix+"manifest.sig",256)
    var m:=_manager.verify_manifest(manifest,signature)
    if m.is_empty() or not m.profiles.has(str(int(p.version))): return _fail("signature")
    var files:Dictionary={}
    for e in m.assets.values(): files["resources/"+e.file]=e
    for e in m.patches.values(): files[e.file]=e
    var size:=0
    for entry in files.values():
        size+=int(entry.size)
        if size>LIMIT: return _fail("size")
    var count:=0
    for name in files:
        var path:=folder.path_join(name)
        var record:Dictionary=files[name]
        if not FileAccess.file_exists(path) or FileAccess.get_sha256(path)!=record.sha256:
            var body:=await _fetch_bytes(prefix+str(name),int(record.size))
            if body.size()!=int(record.size) or Catalog.digest(body).hex_encode()!=record.sha256: return _fail("payload")
            if not _put(path,body): return _fail("storage")
        count+=1
        progress.emit(count,files.size())
        if _cancelled: return _fail("cancelled")
    if not _put(folder.path_join("manifest.sig"),signature) or not _put(folder.path_join("manifest.json"),manifest):
        return _fail("storage")
    var previous:=_manager.catalog.root
    var previous_id:=_manager.active
    if not _manager.mount(folder,int(p.version)): return _fail("activation")
    if not _store.write(SLOT,{"pointer":raw.get_string_from_utf8()}):
        if not _manager.mount(previous,previous_id): _manager.mount(Manager.BUILTIN,0)
        return _fail("checkpoint")
    _highest=int(p.issued)
    return true
