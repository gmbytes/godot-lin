extends SceneTree
## Compare the actual engine C ABI and MethodBind signatures before exposing them to Lin.
const METHODS := {
    "Object.notification": [["int","bool"],"void"],
    "Node.get_node_or_null": [["NodePath"],"Node"],
    "Node2D.set_position": [["Vector2"],"void"],
    "CanvasItem.set_visible": [["bool"],"void"],
    "BaseButton.set_disabled": [["bool"],"void"],
    "Label.set_text": [["String"],"void"]
}
const RECORDS := {
    "GDExtensionInitialization": ["InitInfo",32],
    "GDExtensionGodotVersion2": ["EngineVersion",56],
    "GDExtensionClassCreationInfo6": ["ClassInfo",160],
    "GDExtensionClassMethodInfo": ["MethodInfo",88],
    "GDExtensionPropertyInfo": ["PropertyInfo",48],
    "GDExtensionCallError": ["CallError",12]
}
const TYPES := {
    "GDExtensionBool":"U8", "GDExtensionInitializationLevel":"I32",
    "GDExtensionVariantType":"I32", "GDExtensionCallErrorType":"I32",
    "GDExtensionClassMethodArgumentMetadata":"I32", "int32_t":"I32",
    "uint32_t":"U32", "uint64_t":"U64"
}
const TAGS := {"Label":1,"Node2D":2,"Button":3}
const ADAPTERS := {
    "Label.set_text": ["value: String","WriteLabel(self.id, value)"],
    "Node2D.set_position": ["x: I32, y: I32","Move(self.id, x, y)"],
    "CanvasItem.set_visible": ["value: Bool","SetFlag(self.id, 1, value)"],
    "BaseButton.set_disabled": ["value: Bool","SetFlag(self.id, 2, value)"]
}
const BANNER := "//! Generated from Godot 4.8 Standard by just generate.\n"

func scene_api(parents: Dictionary) -> String:
    var lines := [BANNER]
    for cls in ["Node"] + TAGS.keys():
        lines.append_array(["pub struct %s {" % cls, "    pub id: I64", "}", ""])
    lines.append("def Node {")
    for cls in TAGS:
        lines.append_array(["    pub fun Get%s(self, path: String) -> %s {" % [cls, cls],
            "        %s{ id: Lookup(self.id, path, %d) }" % [cls,TAGS[cls]], "    }"])
    lines.append_array(["}", ""])
    for cls in TAGS:
        var inherited := []
        var parent: String = cls
        while not parent.is_empty():
            inherited.append(parent)
            parent = parents[parent]
        assert("Node" in inherited)
        lines.append("def %s {" % cls)
        for key in ADAPTERS:
            if key.get_slice(".",0) not in inherited:
                continue
            assert(key in METHODS)
            var method: String = key.get_slice(".",1).to_pascal_case()
            lines.append_array(["    pub fun %s(self, %s) -> Bool {" % [method, ADAPTERS[key][0]],
                "        self.id != 0 && " + ADAPTERS[key][1], "    }"])
        lines.append_array(["}", ""])
    return "\n".join(lines)

func _initialize() -> void:
    quit(1)
    var args := OS.get_cmdline_user_args()
    var root := args[0] + "/bin/godot-api/"
    var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(root + "extension_api.json"))
    var header := FileAccess.get_file_as_string(root + "gdextension_interface.h")
    assert([int(data.header.version_major), int(data.header.version_minor),data.header.precision] == [4,8,"single"])
    var sizes := {}
    for row in data.builtin_class_sizes:
        if row.build_configuration == "float_64":
            for rec in row.sizes:
                sizes[rec.name] = rec.size
    for name in ["String","StringName","NodePath","Vector2"]:
        assert(sizes[name] == 8, name)
    var stripped := RegEx.create_from_string("(?s)/\\*.*?\\*/").sub(header, "", true)
    var lines := [BANNER]
    var checks := []
    for cname in RECORDS:
        var name: String = RECORDS[cname][0]
        var fields := RegEx.create_from_string("typedef struct\\s*\\{([^{}]+)\\}\\s*" + cname + ";").search(stripped).get_string(1)
        lines.append_array(["@ReprC","pub struct " + name + " {"])
        var offset := 0
        for decl in fields.split(";"):
            if decl.strip_edges().is_empty():
                continue
            var parts := RegEx.create_from_string("^(.+?)(\\w+)$").search(decl.strip_edges())
            var ctype := parts.get_string(1).strip_edges()
            var field := parts.get_string(2)
            field = {"type":"kind","string":"version_string"}.get(field,field)
            var ty: String = TYPES.get(ctype, "USize")
            if ty == "USize":
                assert("*" in ctype or ctype.ends_with("Ptr") or ("(*" + ctype + ")") in header, ctype)
            var width: int = {"U8":1,"I32":4,"U32":4,"USize":8,"U64":8}[ty]
            offset = (offset + width - 1) & ~(width - 1)
            checks.append('    if OffsetOf[%s]("%s") != %d { return false }' % [name,field,offset])
            offset += width
            lines.append("    pub %s: %s = 0" % [field,ty])
        lines.append_array(["}",""])
    lines.append("pub fun CheckLayout() -> Bool {")
    for rec in RECORDS.values():
        lines.append("    if SizeOf[%s]() != %d { return false }" % rec)
    lines.append_array(checks)
    lines.append_array(["    true","}",""])
    var methods := {}
    var parents := {}
    for cls in data.classes + data.builtin_classes:
        parents[cls.name] = cls.get("inherits","")
        for method in cls.get("methods",[]):
            methods[cls.name + "." + method.name] = method
    for key in METHODS:
        var method: Dictionary = methods[key]
        var params := []
        for arg in method.get("arguments", []):
            params.append(arg.type)
        assert([params, method.get("return_value",{}).get("type","void")] == METHODS[key], key)
        lines.append("pub const HASH_%s: I64 = %d" % [key.get_slice(".",1).to_upper(),method.hash])
    lines.append("pub const HASH_BYTES_SIZE: I64 = %d" % methods["PackedByteArray.size"].hash)
    lines.append("pub const HASH_WORDS_RESIZE: I64 = %d" % methods["PackedInt32Array.resize"].hash)
    var result := {"abi.lin":"\n".join(lines) + "\n", "scene.lin":scene_api(parents)}
    for file in result:
        var dest: String = args[0] + "/framework/fixed/godot_lin/generated/" + file
        if args[1] == "check":
            assert(FileAccess.get_file_as_string(dest).replace("\r\n","\n") == result[file], "Outdated binding: " + file)
        else:
            var output := FileAccess.open(dest, FileAccess.WRITE)
            output.store_string(result[file])
            output.close()
    print("Godot.Lin: %d ABI field offsets, %d MethodBind hashes, %d node types" % [checks.size(),METHODS.size(),TAGS.size()])
    quit(0)
