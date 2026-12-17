extends RefCounted
## Decode a bounded outbox after the Lin call returns. Replies only enter Lin on the next pump.
var _game:Node
var _http:Dictionary={}
var _peers:Dictionary={}
var _pending:Array=[]
var _pumping:=false

func bind(runtime:Node):
    _game=runtime
    runtime.transfers.finished.connect(_http_done)
    runtime.network.connected.connect(_peer_ready)
    runtime.network.disconnected.connect(_peer_closed)
    runtime.network.packet.connect(_packet)

func _queue(op:int,status:int,token:int,body:PackedByteArray):
    if op<=0: return
    if _pending.size()>=128:
        _game.log.info("Services","Reply queue full")
        return
    if body.size()>8192: _pending.append([op,-2,token,PackedByteArray()])
    else: _pending.append([op,status,token,body])

func _reply(op:int,ok:bool,text:=""):
    _queue(op,1 if ok else -1,0,text.to_utf8_buffer())

func _http_done(id:int,ok:bool,status:int,body:PackedByteArray,path:String):
    if not _http.has(id): return
    var reply:int=_http[id]
    _http.erase(id)
    _queue(reply,status if ok else -maxi(1,status),id,body if path=="" else path.to_utf8_buffer())

func _peer_ready(id:StringName):
    if _peers.has(id): _queue(_peers[id],1,0,PackedByteArray())

func _peer_closed(id:StringName,code:int):
    if _peers.has(id):
        _queue(_peers[id],-1,code,PackedByteArray())
        _peers.erase(id)

func _packet(id:StringName,body:PackedByteArray,text:bool):
    if _peers.has(id): _queue(_peers[id],2 if text else 3,0,body)

func pump():
    if _pumping: return
    _pumping=true
    var pending:=_pending
    _pending=[]
    for call in pending:
        _game.host.deliver(call[0],call[1],call[2],call[3])
    var words:PackedInt32Array=_game.host.snapshot(-1)
    var i:=0
    while i+5<=words.size():
        var op:=words[i]
        var reply:=words[i+1]
        i+=2
        var text:=PackedStringArray()
        for n in 3:
            if i>=words.size() or words[i]<0 or i+words[i]>=words.size(): break
            var length:=words[i]
            i+=1
            var bytes:=PackedByteArray()
            bytes.resize(length)
            for j in length: bytes[j]=words[i+j]
            i+=length
            text.append(bytes.get_string_from_utf8())
        if text.size()!=3: break
        _request(op,reply,text[0],text[1],text[2])
    _pumping=false

func _request(op:int,reply:int,key:String,value:String,extra:String):
    match op:
        1: _game.log.info(key,value)
        2: _game.events.post(key,value)
        3: _game.ui.show_view(key)
        4: _game.ui.close(key)
        5: _game.sound.play(_game.releases.catalog.audio("audio/"+key),value)
        6: _game.flow.go(key,value)
        7: _game.scenes.switch_to(key)
        8,9:
            var id:int=_game.transfers.fetch(key) if op==8 else _game.transfers.download(key,value,extra)
            if id!=0: _http[id]=reply
            else: _reply(reply,false)
        10:
            if _game.network.open(key,value): _peers[key]=reply
            else: _reply(reply,false)
        11: _game.network.send_text(key,value)
        12: _game.network.close(key)
        13:
            var bytes:PackedByteArray=_game.releases.catalog.bytes("config/"+key)
            _queue(reply,-1 if bytes.is_empty() else 1,0,bytes)
        14: _reply(reply,true,_game.data.text(key))
        15: _reply(reply,_game.settings.set_value(key,value))
        16:
            var result:Variant=_game.settings.get_value(key)
            _reply(reply,result!=null,str(result) if result!=null else "")
        17:
            var json:Variant=JSON.parse_string(value)
            _reply(reply,json is Dictionary and _game.state.write(key,json))
        18:
            var json:Dictionary=_game.state.read(key)
            _reply(reply,not json.is_empty(),JSON.stringify(json))
        19: _pull(key,reply)
        20: _reply(reply,_game.updates.restore(),str(_game.releases.active))
        21: _game.updates.cancel()

func _pull(base:String,reply:int):
    var ok:bool=await _game.updates.sync(base)
    if is_instance_valid(_game):
        _reply(reply,ok,str(_game.releases.active) if ok else _game.updates.failure)
