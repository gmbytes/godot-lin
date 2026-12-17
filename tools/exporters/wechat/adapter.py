"""Adapt mini-game exporter anchors for Godot 4.8 + Emscripten 6.0.12 in the staged plugin."""

import json
import re

from tools.project import PLATFORMS

# Keep this match exact. A different Emscripten version needs a new review.
EVENT_ORIGINAL = (
    "var specialHTMLTargets=[0,globalThis.document??0,globalThis.window??0];"
    "var findEventTarget=target=>{target=maybeCStringToJsString(target);"
    "var domElement=specialHTMLTargets[target]||globalThis.document?.querySelector(target);"
    "return domElement};"
)
EVENT_PATCH = (PLATFORMS / "wechat/event_targets.js").read_text(encoding="utf8").strip()


def adapt(addon):
    path = addon / "exporter.gd"
    code = path.read_text(encoding="utf8")
    js = (addon / "engine/godot.js").read_text(encoding="utf8")

    def match(pattern):
        parts = re.findall(pattern, js, re.S)
        if len(parts) != 1:
            raise ValueError("Unexpected 4.8 engine wrapper: " + pattern)
        return parts[0]

    def literal(key, value):
        nonlocal code
        pattern = r"(?m)^(\s*var " + re.escape(key) + r' := )(?:\(\n(?:[^\n]*\n)*?[^\n]*\)$|"[^\n]*"$)'
        code, n = re.subn(pattern, lambda m: m[1] + json.dumps(value), code)
        if n != 1:
            raise ValueError("Exporter patch point changed: " + key)

    # Route Emscripten event lookup through the adapter before the exporter
    # records output hashes. Leave the shared browser template unchanged.
    anchor = "\tvar _webgl_check := "
    if js.count(EVENT_ORIGINAL) != 1 or code.count(anchor) != 1:
        raise ValueError("Unexpected Emscripten event target resolver")
    hook = (
        "\tvar _event_original := " + json.dumps(EVENT_ORIGINAL) + "\n"
        "\tvar _event_patch := " + json.dumps(EVENT_PATCH) + "\n"
        "\tif content.count(_event_original) == 1:\n"
        "\t\tcontent = content.replace(_event_original, _event_patch)\n"
        "\t\tmodified = true\n"
        "\telif content.count(_event_patch) != 1:\n"
        '\t\tpush_error("Unexpected Emscripten event target resolver")\n'
        "\t\treturn ERR_INVALID_DATA\n"
    )
    code = code.replace(anchor, hook + anchor, 1)

    # Sample playback is now independent of the optional position-reporting worklet.
    old = match(
        r"let audioPositionWorkletPromise=ctx\.audioWorklet\?ctx\.audioWorklet\.addModule\(\w+\):null;"
    )
    literal("_cpw_old", old)
    literal("_cpw_new", "let audioPositionWorkletPromise=null;")

    # The WebGL capability check allocates a temporary canvas before getContext in 4.8.
    old = match(
        r"const canvas = [^\n]*document\.createElement\('canvas'\)[^\n]*;\s+return !!canvas\.getContext\(\['webgl', 'webgl2'\]\[majorVersion - 1\]\);"
    )
    literal("_webgl_check", old)

    # Emscripten 6 captures the optional hook in a local variable. Reject the engine
    # startup promise too if the native WXWebAssembly promise rejects.
    old = match(
        r"return new Promise\(resolve=>\{instantiateWasm\(info,inst=>resolve\(receiveInstance\(inst\)\)\)\}\)"
    )
    literal("_emscripten_instantiate_plain_old", old)
    literal(
        "_emscripten_instantiate_plain_new",
        "return new Promise((resolve,reject)=>{const op=instantiateWasm(info,inst=>resolve(receiveInstance(inst)));"
        'if(op&&typeof op.then==="function")op.catch(reject)})',
    )

    # Engine.prototype is assigned as a whole in 4.8. Anchor the explicit exports there.
    literal("_prototype_copy_anchor", match(r"\t\tEngine\.prototype = proto;"))
    path.write_text(code, encoding="utf8")
