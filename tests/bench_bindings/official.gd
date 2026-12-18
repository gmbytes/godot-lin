# Official GDScript control. This script is attached only to the benchmark scene.
extends Node

@onready var target: Node3D = $"../Probe"
@onready var caption: Label = $"../Caption"
@onready var action: Button = $"../Action"


func _ready() -> void:
	print("BENCH_GDSCRIPT ready")


func measure(op: int, text: String, count: int, cached: bool) -> int:
	# Keep a String for A1/A2 and an interned StringName for A4.
	var key: Variant = text
	if cached:
		key = StringName(text)
	var start := Time.get_ticks_usec()
	match op:
		1:
			for i in count:
				if not target.call(key): return -4
		2:
			for i in count:
				if not target.call(key, "Node3D"): return -4
		3:
			for i in count:
				if caption.call(key) != "LinAlpha": return -4
		4:
			for i in count:
				target.set(key, 9 if i % 2 == 0 else 11)
		5:
			for i in count:
				if target.get(key) != 7: return -4
		6:
			for i in count:
				target.set(key, i % 2 == 0)
		7:
			for i in count:
				if not target.get(key): return -4
		8:
			for i in count:
				caption.set(key, "LinAlpha" if i % 2 == 0 else "LinBravo")
		9:
			for i in count:
				if caption.get(key) != "LinAlpha": return -4
		10:
			for i in count:
				target.set(key, Vector3(1, 2, 3) if i % 2 == 0 else Vector3(4, 5, 6))
		11:
			for i in count:
				if target.get(key) != Vector3(1, 2, 3): return -4
		12:
			for i in count:
				if not action.has_signal(key): return -4
		13:
			for i in count:
				if action.has_signal(key): return -4
		14:
			for i in count:
				target.call_deferred(key)
		15:
			for i in count:
				if action.emit_signal(key) != OK: return -4
		16:
			for i in count:
				if action.emit_signal(key, true) != OK: return -4
		17:
			for i in count:
				target.set_deferred(key, 11)
		18:
			for i in count:
				target.translate(Vector3(1, 0, 0))
		19:
			for i in count:
				target.rotation = Vector3.ZERO if i % 2 == 0 else Vector3(0, 0.125, 0)
		20:
			for i in count:
				if target.rotation.y != 0.125: return -4
		21:
			for i in count:
				target.visible = i % 2 == 0
		22:
			for i in count:
				if not target.visible: return -4
		23:
			for i in count:
				target.name = "LinAlpha" if i % 2 == 0 else "LinBravo"
		24:
			for i in count:
				if target.name.is_empty(): return -4
		25:
			for i in count:
				target.process_priority = 9 if i % 2 == 0 else 11
		26:
			for i in count:
				if target.process_priority != 7: return -4
		_:
			return -7
	return Time.get_ticks_usec() - start
