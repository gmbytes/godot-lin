extends RefCounted
## Host for the common Lin command interface. No game formulas live here.
const RESET := 0
const REVERT := -1
const APPLY := -2
const ACTIVE := -3
const PRESET := -4

var node: Node
var bridge: JavaScriptObject

var native := false

func attach(parent: Node) -> bool:
    native = not OS.has_feature("web")
    if native:
        if not ClassDB.class_exists(&"LinHost"):
            return false
        node = ClassDB.instantiate(&"LinHost")
    else:
        bridge = JavaScriptBridge.get_interface("LinGame")
        if bridge == null:
            return false
        node = preload("res://framework/godot_binding/scene.gd").new()
    node.name = "LinHost"
    parent.add_child(node)
    if not native: node.install(bridge,dispatch)
    return dispatch(RESET) >= 0

func install(id:int, payload:PackedByteArray, functions:int) -> int:
    if not native: return -3
    return node.call(&"dispatch", APPLY, id, payload, functions)

func dispatch(op:int, first:=0, second:=0) -> int:
    if op == APPLY:
        return -3
    if native:
        if op == PRESET:
            return node.call(&"dispatch", op, first)
        if op > 0:
            return node.call(&"dispatch", op, first, second)
        return node.call(&"dispatch", op)
    if op == RESET: node.reset()
    var packet: Dictionary = JSON.parse_string(bridge.dispatch(op, first, second))
    if not node.apply_batch(packet.batch): return -2
    return int(packet.value)

func snapshot(kind := 0) -> PackedInt32Array:
    if native:
        return node.call(&"snapshot",kind)
    var values: Array = JSON.parse_string(bridge.snapshot(kind))
    return PackedInt32Array(values)

func deliver(op:int,status:int,token:int,bytes:PackedByteArray) -> int:
    if op<=0 or bytes.size()>8192: return -3
    var n:int
    if native: n=node.call(&"dispatch",-5,bytes)
    else: n=bridge.receive(JSON.stringify(Array(bytes)))
    if n!=bytes.size(): return -3
    return dispatch(op,status,token)
