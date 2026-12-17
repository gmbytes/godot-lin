"""Generate the Godot 4.8 ABI records and Lin scene wrappers for both backends."""
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[4]
CACHE = ROOT / 'artifacts/godot-api'
DEST = ROOT / 'framework/fixed/godot_lin/generated'
# Opaque pointers have the same ABI as USize. Method argument types are checked
# against the actual export so a changed signature cannot silently reach ptrcall.
METHODS = {
    "Object.notification": (["int", "bool"], "void"),
    "Node.get_node_or_null": (["NodePath"], "Node"),
    "Node2D.set_position": (["Vector2"], "void"),
    "CanvasItem.set_visible": (["bool"], "void"),
    "BaseButton.set_disabled": (["bool"], "void"),
    "Label.set_text": (["String"], "void"),
}
RECORDS = {
    "GDExtensionInitialization": ("InitInfo", 32),
    "GDExtensionGodotVersion2": ("EngineVersion", 56),
    "GDExtensionClassCreationInfo6": ("ClassInfo", 160),
    "GDExtensionClassMethodInfo": ("MethodInfo", 88),
    "GDExtensionPropertyInfo": ("PropertyInfo", 48),
    "GDExtensionCallError": ("CallError", 12),
}
TYPES = {
    "GDExtensionBool": "U8", "GDExtensionInitializationLevel": "I32",
    "GDExtensionVariantType": "I32", "GDExtensionCallErrorType": "I32",
    "GDExtensionClassMethodArgumentMetadata": "I32", "int32_t": "I32",
    "uint32_t": "U32", "uint64_t": "U64"
}


TAGS = {"Label":1, "Node2D":2, "Button":3}
ADAPTERS = {
    "Label.set_text": ("value: String","WriteLabel(self.id, value)"),
    "Node2D.set_position": ("x: I32, y: I32","Move(self.id, x, y)"),
    "CanvasItem.set_visible": ("value: Bool","SetFlag(self.id, 1, value)"),
    "BaseButton.set_disabled": ("value: Bool","SetFlag(self.id, 2, value)"),
}


def scene_api(classes, banner):
    """Emit only verified methods inherited by the exposed node type."""
    parents = {row['name']:row.get('inherits') for row in classes}
    lines = [banner]
    for cls in ("Node",*TAGS):
        lines.extend([f'pub struct {cls} {{','    pub id: I64','}', ''])
    lines.append('def Node {')
    for cls,tag in TAGS.items():
        lines.extend([f'    pub fun Get{cls}(self, path: String) -> {cls} {{',
                      f'        {cls}{{ id: Lookup(self.id, path, {tag}) }}','    }'])
    lines.extend(['}', ''])
    for cls in TAGS:
        inherited = set()
        parent = cls
        while parent:
            inherited.add(parent)
            parent = parents[parent]
        if 'Node' not in inherited:
            raise ValueError(cls)
        lines.append(f'def {cls} {{')
        for key,(args,call) in ADAPTERS.items():
            owner,method = key.split('.')
            if owner not in inherited:
                continue
            if key not in METHODS:
                raise ValueError(key)
            name = ''.join(part.title() for part in method.split('_'))
            lines.extend([f'    pub fun {name}(self, {args}) -> Bool {{',
                          f'        self.id != 0 && {call}', '    }'])
        lines.extend(['}', ''])
    return '\n'.join(lines)


def generate(check=False):
    CACHE.mkdir(exist_ok=True, parents=True)
    spec = json.loads((ROOT / 'thirdpart/dependencies.json').read_bytes())['godot']
    engine = ROOT / 'thirdpart/godot' / ('Godot_v' + spec['version'] + '_win64_console.exe')
    subprocess.run([engine, '--headless', '--dump-extension-api', '--dump-gdextension-interface'],
                   cwd=CACHE, check=True)
    data = json.loads((CACHE/'extension_api.json').read_bytes())
    header = (CACHE/'gdextension_interface.h').read_text(encoding='utf8')
    h = data['header']
    if (h['version_major'], h['version_minor'], h['precision']) != (4, 8, 'single'):
        raise ValueError(h)
    sizes = next(row for row in data['builtin_class_sizes'] if row['build_configuration']=='float_64')
    actual = {row['name']:row['size'] for row in sizes['sizes']}
    for name in ['String','StringName','NodePath','Vector2']:
        if actual[name] != 8:
            raise ValueError(name)
    banner = '//! Generated from Godot 4.8 Standard by framework/fixed/godot_lin/generator/generate.py.\n'
    result = [banner]
    checks = []
    stripped = re.sub(r'/\*.*?\*/', '', header, flags=re.S)
    for cname,(name,_) in RECORDS.items():
        fields = re.search(r'typedef struct\s*\{([^{}]+)\}\s*'+cname+r';',stripped)[1]
        result += ['@ReprC','pub struct '+name+' {']
        offset = 0
        for decl in fields.split(';'):
            if not decl.strip():
                continue
            ctype, field = re.fullmatch(r'(.+?)(\w+)',decl.strip()).groups()
            ctype = ctype.strip()
            field = {'type':'kind','string':'version_string'}.get(field,field)
            ty = TYPES.get(ctype)
            if not ty:
                if '*' not in ctype and not ctype.endswith("Ptr") and not re.search(r'\(\*'+ctype+r'\)', header):
                    raise ValueError(ctype)
                ty = 'USize'
            width = {'U8':1,'I32':4,'U32':4,'USize':8,'U64':8}[ty]
            offset = (offset + width-1)//width*width
            checks.append(f'    if OffsetOf[{name}]("{field}") != {offset} {{ return false }}')
            offset += width
            result.append(f'    pub {field}: {ty} = 0')
        result += ['}', '']
    result += ['pub fun CheckLayout() -> Bool {']
    for name, size in RECORDS.values():
        result.append(f'    if SizeOf[{name}]() != {size} {{ return false }}')
    result += checks
    result += ['    true','}', '']
    methods = {c['name']+'.'+m['name']:m for c in data['classes'] for m in c.get('methods',[])}
    for key, sig in METHODS.items():
        method = methods[key]
        if ([p["type"] for p in method.get("arguments",[])],method.get("return_value",{}).get("type","void")) != sig:
            raise ValueError(key)
        result.append(f'pub const HASH_{key.split(".")[1].upper()}: I64 = {method["hash"]}')
    packed = next(b for b in data['builtin_classes'] if b['name']=='PackedByteArray')
    size = next(m for m in packed['methods'] if m['name']=='size')
    result.append(f'pub const HASH_BYTES_SIZE: I64 = {size["hash"]}')
    ints = next(b for b in data['builtin_classes'] if b['name']=='PackedInt32Array')
    resize = next(m for m in ints['methods'] if m['name']=='resize')
    result.append(f'pub const HASH_WORDS_RESIZE: I64 = {resize["hash"]}')
    DEST.mkdir(parents=True,exist_ok=True)
    for file,content in {'abi.lin':'\n'.join(result)+'\n','scene.lin':scene_api(data['classes'],banner)}.items():
        dest = DEST / file
        if check:
            if not dest.exists() or dest.read_text(encoding='utf8') != content:
                raise ValueError(f'Outdated binding: {dest}')
        else:
            dest.write_text(content,encoding='utf8',newline='\n')
    print(f'Godot.Lin: {len(checks)} ABI field offsets, {len(METHODS)} MethodBind hashes, {len(TAGS)} node types')


if __name__ == '__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--check',action='store_true')
    generate(parser.parse_args().check)
