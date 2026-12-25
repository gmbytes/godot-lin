// Mutate only the workspace compiler's disposable API check, never an authored file.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {sdkPrefix,files,inside,read,write} from '../tools/shared/host.mjs'

const [compiler,dir]=process.argv.slice(2)
assert(/^tmp_\d+$/.test(path.basename(dir)))
inside('bin/godot-api',dir)
// The host provides hooks at compile time. Registration and connection logic
// must survive staging byte-for-byte, including on Windows with CRLF checkouts.
for (const source of ['native.lin','nodes.lin','instances.lin','signals.lin','lifecycle.lin']) {
    const origin=source==='lifecycle.lin'?'framework/bindings':'plugins/godot-lin-binding/src'
    const content=fs.readFileSync(path.join(sdkPrefix,origin,source))
    for (const target of [dir,path.join(dir,'wasm')])
        assert.deepEqual(fs.readFileSync(path.join(target,'godot/src',source)),content,source)
}
const sources=[...files(dir)].filter(([name])=>name.endsWith('.lin') && !name.includes('/.lin/'))
for(const generated of ['services/generated_views.lin','src/ui/generated_views.lin','src/generated_ui_dispatch.generated.lin'])
    assert(sources.some(([name])=>name===generated),generated)
for (const [name,file] of sources) assert.match(read(file),/^@file:NoGC$/m,name)
// The hosted Web build replaces native MethodBind slots with removable
// typed functions. Verify every entry, including those the fixture never calls.
const sceneRoutes=file=>[...read(path.join(dir,file)).matchAll(/^fun (Route\w+\(id: I64, args: USize, result: USize\) -> Bool)/gm)]
    .map(match=>match[1]).sort()
const sceneNative=sceneRoutes('godot/src/routes.lin')
const sceneWeb=sceneRoutes('wasm/godot/src/web.lin')
assert(sceneNative.some(name=>name.startsWith('RouteCamera3DProjectRayNormal(')))
assert.equal(new Set(sceneNative).size,sceneNative.length,'duplicate native call route')
assert.deepEqual(sceneWeb,sceneNative,'scene call routes differ between Web and native')
console.log('PASS',sceneNative.length,'static scene routes on native and WASM')
// Native and Web must expose the same signatures and hashes in every split file.
const routes=new Map(), native=new Map(), web=new Map()
const nativeTypes=new Set(), webTypes=new Set()
for(const [name,file] of sources) {
    if (!/\/classes(?:_\d+)?\.lin$/.test(name)) continue
    const wasm=name.startsWith('wasm/')
    const code=read(file)
    const signatures=wasm?web:native
    for(const [,type] of code.matchAll(/^pub struct (\w+)Api \{\}/gm)) (wasm?webTypes:nativeTypes).add(type)
    for(const [,method,hash,kind,body] of code.matchAll(/^    \/\/\/ (\S+) +(\d+) (ptrcall|typed|Variant)\r?\n([\s\S]*?)^    \}/gm)) {
        assert(!signatures.has(method),method)
        signatures.set(method,[hash,body.split(/\r?\n/)[0],kind==='Variant'])
        if(!wasm) routes.set(method,kind)
        if(kind==='Variant') {
            assert.match(body,/receiver\.Call\(|\bStatic\(/,method)
            continue
        }
        assert.equal(kind,wasm?'typed':'ptrcall',method)
        assert.match(body,wasm?/\bWebTyped\(/:/\b(?:Invoke|ApiReturn)\(method,/,method)
        assert.doesNotMatch(body,/receiver\.Call\(|\bStatic\(|\bMark\(\)/,method)
    }
}
assert.equal(web.size,native.size)
for(const [key,signature] of native) assert.deepEqual(web.get(key),signature,key)
// Compare against the original engine dump as well. Two generated targets
// could otherwise agree on the same missing class or an incorrect signature.
const classes=JSON.parse(read(path.join(dir,'..','extension_api.json'))).classes.filter(c=>c.api_type!=='editor')
const expectedTypes=new Set(classes.map(c=>c.name))
assert.deepEqual(nativeTypes,expectedTypes,'missing native runtime API classes')
assert.deepEqual(webTypes,expectedTypes,'missing Web runtime API classes')
let spatialClasses=0, spatialMethods=0
for(const cls of classes) {
    const spatial=cls.name.includes('3D')
    if (spatial) spatialClasses++
    for(const method of cls.methods??[]) {
        if (method.is_vararg || method.is_virtual) continue
        const key=cls.name+'.'+method.name
        assert.equal(native.get(key)?.[0],String(method.hash),key+' engine hash')
        if (spatial) {
            assert.equal(routes.get(key),'ptrcall',key)
            spatialMethods++
        }
    }
}
console.log('PASS against Godot dump,',spatialClasses,'runtime class names containing 3D,',spatialMethods,'fixed methods')
const module=new WebAssembly.Module(fs.readFileSync(path.join(dir,'api.wasm')))
const imports=new Set(WebAssembly.Module.imports(module).map(entry=>entry.name))
for(const symbol of ['gd_typed','gd_callv']) assert(imports.has(symbol),symbol)
const fallback=[...routes].filter(([,route])=>route==='Variant').map(([key])=>key).sort()
assert.deepEqual(fallback,['GDExtensionManager.load_extension_from_function',
    'OpenXRAPIExtension.set_custom_play_space','OpenXRAPIExtension.transform_from_pose'])
assert.equal(routes.size,15214,'Review Godot 4.8 API coverage when the dump changes')
for(const key of ['Node.get_name','Node.set_name','Node.get_process_priority','Node.set_process_priority',
    'Node3D.translate','Node2D.set_position','Sprite2D.set_frame','Range.set_value','CanvasItem.set_visible','Line2D.set_points',
    'Camera3D.get_camera_projection','MeshInstance3D.get_active_material','Skeleton3D.get_bone_name',
    'PhysicsDirectSpaceState3D.intersect_ray','RayCast3D.get_collider','NavigationAgent3D.get_next_path_position',
    'Node.move_child','BoxContainer.set_vertical','CanvasLayer.set_scale','Control.get_mouse_behavior_recursive',
    'Node.get_window','Window.get_size','CanvasItem.get_viewport_rect','Node.get_viewport','Viewport.gui_get_focus_owner',
    'Object.get','Object.set','Object.has_signal','Object.set_deferred','Object.set_meta',
    'Image.create','Tween.interpolate_value']) assert.equal(routes.get(key),'ptrcall',key)
for(const key of ['Object.call','Object.emit_signal','Node.rpc']) assert(!routes.has(key),key)
console.log('PASS native / WASM signatures,',routes.size-fallback.length,'ptrcall / typed,',fallback.length,'Variant')
const probes=['services/services.lin','services/updates.lin','services/gesture.lin','services/virtual_rows.lin',
    'services/preload.lin','services/inspect.lin','services/usage.lin','godot/src/variant.lin','godot/src/classes.lin',
    'godot/src/class_tags.lin','godot/src/ptrcall_native.lin','godot/src/variant_native.lin',
    'godot/src/instances.lin','godot/src/scene.lin','godot/src/routes.lin']
for (const name of probes) {
    const file=inside(dir,path.join(dir,name))
    const original=fs.readFileSync(file)
    try {
        fs.appendFileSync(file,'\npub fun ManagedAllocationMustFail() -> List[I64] { [1,2] }\n')
        const result=spawnSync(compiler,['check',path.join(dir,name.split('/')[0])],
            {encoding:'utf8',timeout:45000,windowsHide:true})
        if (result.error) throw result.error
        const log=result.stdout+result.stderr
        assert.notEqual(result.status,0,'GC allocation compiled in '+name)
        assert.match(log,/SEM041.*@NoGC/,log.slice(0,640))
    } finally { write(file,original) }
}
console.log('PASS NoGC on',sources.length,'Lin files, compiler rejected all',probes.length,'allocation probes')
