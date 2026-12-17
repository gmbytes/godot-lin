extends Node
## Peer lifetime is scoped to one game. Only secure transports or a loopback fixture are accepted.
signal connected(channel:StringName)
signal packet(channel:StringName, data:PackedByteArray, text:bool)
signal disconnected(channel:StringName, code:int)
var peers:Dictionary={}
var timeout_ms:=10000
var packet_limit:=262144
var max_channels:=8

static func valid_url(url:String,websocket:=false) -> bool:
    var secure:="wss://" if websocket else "https://"
    var local:="ws://" if websocket else "http://"
    if url.contains("@") or url.contains("\\") or url.contains("\n") or url.contains("\r"): return false
    if url.begins_with(secure): return url.length()>secure.length() and not url.substr(secure.length()).begins_with("/")
    if not url.begins_with(local): return false
    var host:=url.substr(local.length()).get_slice("/",0).get_slice(":",0)
    return host in ["127.0.0.1","localhost"]

func open(name_id:StringName, url:String) -> bool:
    if name_id==&"" or peers.has(name_id) or peers.size()>=max_channels or not valid_url(url,true): return false
    var peer:=WebSocketPeer.new()
    peer.inbound_buffer_size=packet_limit
    peer.outbound_buffer_size=packet_limit
    if peer.connect_to_url(url)!=OK: return false
    peers[name_id]={"socket":peer,"ready":false,"start":Time.get_ticks_msec()}
    return true

func send_text(name_id:StringName, text:String) -> bool:
    if not peers.has(name_id) or text.to_utf8_buffer().size()>packet_limit: return false
    var p:WebSocketPeer=peers[name_id].socket
    return p.get_ready_state()==WebSocketPeer.STATE_OPEN and p.send_text(text)==OK

func close(name_id:StringName):
    if not peers.has(name_id): return
    var p:WebSocketPeer=peers[name_id].socket
    peers.erase(name_id)
    p.close(1000)
    disconnected.emit(name_id,1000)

func _process(_delta):
    for id in peers.keys():
        if not peers.has(id): continue
        var info:Dictionary=peers[id]
        var p:WebSocketPeer=info.socket
        p.poll()
        var state:=p.get_ready_state()
        if state==WebSocketPeer.STATE_OPEN:
            if not info.ready:
                info.ready=true
                connected.emit(id)
            var limit:=32
            while peers.has(id) and peers[id].socket==p and limit>0 and p.get_available_packet_count()>0:
                var body:=p.get_packet()
                if body.size()<=packet_limit: packet.emit(id,body,p.was_string_packet())
                limit-=1
        elif state==WebSocketPeer.STATE_CLOSED or (not info.ready and Time.get_ticks_msec()-info.start>timeout_ms):
            peers.erase(id)
            var code:=p.get_close_code() if state==WebSocketPeer.STATE_CLOSED else -1
            if state!=WebSocketPeer.STATE_CLOSED: p.close()
            disconnected.emit(id,code)

func clear():
    for id in peers.keys(): close(id)
