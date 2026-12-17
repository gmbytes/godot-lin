extends RefCounted
enum Level { TRACE, INFO, WARNING, ERROR }
var threshold := Level.INFO
var capacity := 160
var _entries: Array[Dictionary]=[]
var echo:=true

func write(level:Level, area:String, message:String):
    if level<threshold or level>Level.ERROR: return
    var label:=str(Level.keys()[level])
    var line:={"ms":Time.get_ticks_msec(),"level":label,"area":area.left(40),"message":message.left(1024)}
    _entries.push_back(line)
    while _entries.size()>maxi(capacity,1): _entries.pop_front()
    if echo: print("[",label,"] ",line.area," ",line.message)

func info(area:String, message:String):
    write(Level.INFO,area,message)

func recent(n:=16) -> Array:
    return _entries.slice(maxi(0,_entries.size()-maxi(0,n))).duplicate(true)
