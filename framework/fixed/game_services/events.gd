extends RefCounted
## Scoped, main-thread events. A post made inside a callback belongs to the next frame.
const LIMIT := 1024
var _handlers := {}
var _queue := []
var delivered := 0

func listen(topic:StringName, fn:Callable, once:=false) -> bool:
    if topic==&"" or not fn.is_valid(): return false
    if not _handlers.has(topic): _handlers[topic]={}
    if _handlers[topic].has(fn): return false
    _handlers[topic][fn]=once
    return true

func remove(topic:StringName, fn:Callable):
    if _handlers.has(topic):
        _handlers[topic].erase(fn)
        if _handlers[topic].is_empty(): _handlers.erase(topic)

func send(topic:StringName, payload:Variant=null):
    var list:Dictionary=_handlers.get(topic,{})
    for fn:Callable in list.keys():
        if not list.has(fn): continue
        if not fn.is_valid():
            remove(topic,fn)
            continue
        if list[fn]: remove(topic,fn)
        fn.call(payload)
        delivered+=1

func post(topic:StringName,payload:Variant=null) -> bool:
    if topic==&"" or _queue.size()>=LIMIT: return false
    if payload is Dictionary or payload is Array: payload=payload.duplicate(true)
    _queue.append([topic,payload])
    return true

func flush():
    var batch:=_queue
    _queue=[]
    for pair in batch: send(pair[0],pair[1])

func clear():
    _queue.clear()
    _handlers.clear()
