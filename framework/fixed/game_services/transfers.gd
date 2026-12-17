extends Node
## One bounded task queue for transient HTTP responses and verified downloads.
const Network=preload("res://framework/game_services/network.gd")
const Catalog=preload("res://framework/game_resources/catalog.gd")
signal started(id:int)
signal progress(id:int,received:int,total:int)
signal finished(id:int,success:bool,status:int,body:PackedByteArray,path:String)
var concurrency:=3
var capacity:=64
var timeout:=20.0
var _next:=0
var _waiting:Array[Dictionary]=[]
var _active:Dictionary={}
var _directory:=""

func bind(directory:String) -> bool:
    _directory=ProjectSettings.globalize_path(directory.path_join("downloads"))
    return DirAccess.make_dir_recursive_absolute(_directory)==OK

func fetch(url:String, priority:=0, method:=HTTPClient.METHOD_GET, body:="") -> int:
    if not method in [HTTPClient.METHOD_GET,HTTPClient.METHOD_POST]: return 0
    return _add(url,"","",priority,method,body)

func fetch_bytes(url:String,limit:int,priority:=0) -> int:
    if limit<=0 or limit>Catalog.LIMIT: return 0
    return _add(url,"","",priority,HTTPClient.METHOD_GET,"",limit)

func download(url:String,name_id:String,sha256:String,priority:=0) -> int:
    if not name_id.is_valid_identifier() or _directory.is_empty(): return 0
    if sha256.length()!=64 or not sha256.is_valid_hex_number(false): return 0
    return _add(url,name_id,sha256.to_lower(),priority,HTTPClient.METHOD_GET,"")

func _add(url:String,dest:String,digest:String,priority:int,method:int,body:String,limit:=1048576) -> int:
    if not Network.valid_url(url) or count()>=capacity: return 0
    _next+=1
    var item:={"id":_next,"url":url,"priority":priority,"digest":digest,"file":dest,"method":method,"body":body,"received":-1,"limit":limit}
    var index:=0
    while index<_waiting.size() and _waiting[index].priority>=priority: index+=1
    _waiting.insert(index,item)
    return _next

func count() -> int:
    return _active.size()+_waiting.size()

func cancel(id:int) -> bool:
    for i in _waiting.size():
        if _waiting[i].id==id:
            _waiting.remove_at(i)
            finished.emit(id,false,-1,PackedByteArray(),"")
            return true
    if not _active.has(id): return false
    _active[id].http.cancel_request()
    _complete(HTTPRequest.RESULT_REQUEST_FAILED,-1,[],PackedByteArray(),id)
    return true

func _process(_delta):
    while not _waiting.is_empty() and _active.size()<concurrency:
        var item:Dictionary=_waiting.pop_front()
        var id:int=item.id
        var req:=HTTPRequest.new()
        req.timeout=timeout
        req.max_redirects=0
        req.body_size_limit=Catalog.LIMIT if item.file!="" else item.limit
        add_child(req)
        item.http=req
        _active[id]=item
        req.request_completed.connect(_complete.bind(id),CONNECT_ONE_SHOT)
        var headers:=PackedStringArray()
        if item.method==HTTPClient.METHOD_POST: headers.append("Content-Type: application/json")
        var err:=req.request(item.url,headers,item.method,item.body)
        if err!=OK:
            _complete(HTTPRequest.RESULT_REQUEST_FAILED,0,[],PackedByteArray(),id)
        else: started.emit(id)
    for id in _active.keys():
        if not _active.has(id): continue
        var task:Dictionary=_active[id]
        var req:HTTPRequest=task.http
        var n:=req.get_downloaded_bytes()
        if n!=task.received:
            task.received=n
            progress.emit(id,n,req.get_body_size())

func _complete(result:int,status:int,_headers,body:PackedByteArray,id:int):
    if not _active.has(id): return
    var task:Dictionary=_active[id]
    _active.erase(id)
    task.http.queue_free()
    var ok:=result==HTTPRequest.RESULT_SUCCESS and status>=200 and status<300
    var path:=""
    if task.file!="":
        ok=ok and not body.is_empty() and Catalog.digest(body).hex_encode()==task.digest
        if ok:
            path=_directory.path_join(task.file+"-"+task.digest)
            var tmp:=path+"."+str(id)+".part"
            var f:=FileAccess.open(tmp,FileAccess.WRITE)
            ok=f!=null
            if ok:
                f.store_buffer(body)
                f.close()
                ok=FileAccess.get_sha256(tmp)==task.digest
                if ok and (not FileAccess.file_exists(path) or FileAccess.get_sha256(path)!=task.digest):
                    ok=DirAccess.rename_absolute(tmp,path)==OK
                if FileAccess.file_exists(tmp): DirAccess.remove_absolute(tmp)
        body=PackedByteArray()
    finished.emit(id,ok,status,body if ok else PackedByteArray(),path if ok else "")

func clear():
    _waiting.clear()
    for item in _active.values():
        item.http.cancel_request()
        item.http.queue_free()
    _active.clear()
