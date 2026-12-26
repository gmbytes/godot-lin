// 两个目标只链接纯 Lin 源码。需要场景输入时，工作区工具已在隔离工程导出快照。
import path from 'node:path'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {paths} from '../../tools/editor/preview.mjs'
import {sdkPrefix,files,read,write,save,run,temporary,inside,json,digest,spec} from '../../tools/shared/host.mjs'
import {pressDuration,resolveTap} from '../platforms/touch.mjs'

const id=(process.env.LIN_ARGS||'').trim()
const lin=path.resolve(process.argv[2])
const sizes=[[1080,2340],[1080,2392],[1080,2400],[1280,2772],[1440,3120],[1440,3200],
    [1170,2532],[1206,2622],[1320,2868],[1080,1920],[1536,2048],[1800,2520],[1960,1960],
    [900,1440],[540,960],[1440,3440]].flatMap(([w,h])=>w===h?[[w,h]]:[[h,w],[w,h]])
// Sample() in probe.lin combines density, fixed orientation, safe insets and capsule.
const casesPerSize=3*2*2*2
assert.equal(sizes.length,31)
const samples=sizes.length*casesPerSize
assert.equal(samples,744)
const tmp=temporary('bin/reports','layout_')
try {
    const out=tmp.dir
    const put=(file,body)=>write(out+'/'+file,body)
    const source=(file,name)=>put(name,read(file))
    put('services/lin.toml','[package]\nlin="='+spec.lin.version+'"\nname="services"\nversion="0.1.0"\nentry="."\nbare=true\n')
    put('lin.toml','[package]\nlin="='+spec.lin.version+'"\nname="layout_checks"\nversion="0.1.0"\nentry="src"\n[dependencies]\nservices={path="./services"}\n')
    for (const file of ['layout','transform','safe_area','orientation','tracks','viewport','nine_slice']) source(sdkPrefix+'framework/game/ui/internal/'+file+'.lin','services/'+file+'.lin')
    source(sdkPrefix+'framework/game/ui/internal/anchor.lin','services/anchor.lin')
    let points=0, expected=0, mountedAssisted=0
    if (id) {
        const game=paths(id)
        // A leading underscore excludes a Lin source from package discovery.
        if(process.argv[3]) source(process.argv[3],'src/layout_fixture.lin')
        const recipe=json(inside(game,game+'/tests/layout.json'))
        for (const [name,file] of files(process.env.LIN_LOGIC_SOURCES)) source(file,'src/'+name)
        source(inside(game,game+'/tests/layout/check.lin'),'src/game_check.lin')
        points=recipe.points; expected=recipe.assisted
        mountedAssisted=recipe.mount_assisted ?? null
        assert(Number.isInteger(points) && points>=0 && Number.isInteger(expected))
    } else put('src/game_check.lin','@file:NoGC\nimport services\nfun GameLayout(a:services.LayoutSnapshot,portrait:Bool) -> I64 { 0 }\n')
    source(sdkPrefix+'tests/layout/probe.lin','src/probe.lin')
    source(sdkPrefix+'tests/layout/mount.lin','src/mount.lin')
    put('src/windows.lin','@file:NoGC\n'+['Width','Height'].map((name,axis)=>'fun '+name+'(i:I64) -> F64 { let values:Array[I64,'+sizes.length+']=['+sizes.map(s=>s[axis]).join(',')+']; values[i] as F64 }').join('\n')+'\n')
    // Game-owned modules may create persistent state at startup. The shared
    // layout, in contrast, must link with no Lin managed runtime at all.
    const bare=id?[]:['--bare']
    if(!id) run(lin,['build','--bare','--no-cache','--shared','--target','x86_64-windows','-o','layout.dll'],{cwd:out})
    run(lin,['build',...bare,'--no-cache','--shared','--target','wasm32-none','-o','probe.wasm'],{cwd:out})
    const module=await WebAssembly.compile(readFileSync(out+'/probe.wasm'))
    assert.deepEqual(WebAssembly.Module.imports(module),[],'layout must not depend on the host')
    const instance=await WebAssembly.instantiate(module,{})
    if (!id) console.log('PASS --bare x86_64-windows link and wasm32-none (no imports)')
    const transitions=15
    assert.equal(Number(instance.exports.transitions()),transitions,'WASM layout transitions')
    const queries=6
    put('src/main.lin','import std.strings\npub fun Main() -> I64 {\n    Println(I64ToString(Transitions()))\n    Println(I64ToString(MountEdges()))\n    for i in 0..'+samples+' {\n        for q in 0..'+queries+' { Println(I64ToString(Sample(i as I32,q as I32))) }\n    }\n    0\n}\n')
    run(lin,['build','--no-cache','-o','probe.exe'],{cwd:out})
    const native=run(out+'/probe.exe',[]).trim().split(/\s+/).map(Number)
    assert.equal(native.shift(),transitions,'Native layout transitions')
    assert.equal(native.shift(),1,'native mount edge cases')
    assert.equal(Number(instance.exports.mount_edges()),1,'WASM mount edge cases')
    assert.equal(native.length,samples*queries)
    const mounted={accepted:0,rotated:0,assisted:0,autoPoses:0}
    const report={game:id||null,bare:!id,samples,transitions,landscape:0,portrait:0,rotated:0,points:0,gamePoints:0,assisted:0,mode:{1:0,2:0,3:0}}
    if(process.argv[3]) report.fixture_sha256=digest(out+'/src/layout_fixture.lin')
    const failures=new Map()
    for(let k=0;k<samples;k++) {
        const [w,h]=sizes[Math.floor(k/casesPerSize)]
        const portrait=!!(k%2),scale=portrait?Math.min(w/1080,h/1920):Math.min(w/1920,h/1080)
        const result=native.slice(k*queries,(k+1)*queries)
        const wasm=result.map((_,q)=>Number(instance.exports.sample(k,q)))
        assert.deepEqual(wasm,result,'native vs wasm at '+k)
        const [status,width,height,ratio,grid,poses]=result
        assert.equal(poses,portrait?0:3,'auto poses '+JSON.stringify({k,w,h,poses}))
        mounted.autoPoses+=poses
        assert(grid>=0,'mount case '+JSON.stringify({k,w,h,portrait,grid}))
        assert.equal(grid===0,portrait?w>h:h>w,'grid orientation '+k)
        if(grid>0) { mounted.accepted++;mounted.assisted+=grid-1 } else mounted.rotated++
        assert(Math.abs(width/10000-w/scale)<0.000051 && Math.abs(height/10000-h/scale)<0.000051)
        assert(Math.abs(ratio/1e6-scale)<0.00000051)
        if (status<0) {
            const info=failures.get(status) || {first:{k,w,h,portrait},count:0}
            info.count++
            failures.set(status,info)
            continue
        }
        const rotated=portrait?w>h:h>w
        assert.equal(status===0,rotated)
        if(rotated) { report.rotated++; continue }
        report[portrait?'portrait':'landscape']++
        report.mode[Math.floor(status/10)]++
        report.points+=8
        report.gamePoints+=points
        report.assisted+=status%10
    }
    assert.equal(failures.size,0,JSON.stringify(Object.fromEntries(failures)))
    assert.deepEqual([report.landscape,report.portrait,report.rotated,report.points],[192,192,360,3072])
    assert.equal(report.assisted,expected)
    assert.deepEqual([mounted.accepted,mounted.rotated],[384,360])
    assert.equal(mounted.autoPoses,1116)
    if(mountedAssisted!==null) assert.equal(mounted.assisted,mountedAssisted,'mounted map assistance cases')
    report.mount=mounted
    assert.deepEqual(resolveTap({target:'go'},'UI_TARGET go 10 20 90 60\nUI_TARGET go 13 60 100 70',200,140),[26,120])
    assert.deepEqual(resolveTap([40,20],'',200,80,80,40),[100,40])
    assert.throws(()=>resolveTap({target:'go'},'UI_TARGET go 100 20 100 80',100,80))
    assert.throws(()=>resolveTap({target:'go'},'UI_TARGET go 20 20 100 80',80,100))
    assert.equal(pressDuration({target:'go'}),0)
    assert.equal(pressDuration({target:'card',hold_ms:800}),800)
    for(const hold_ms of [0,1.5,5001,'800']) assert.throws(()=>pressDuration({hold_ms}))
    assert.throws(()=>pressDuration({hold_ms:800,drop:'plot0'}))
    save('bin/reports/'+(id?id+'_':'')+'layout.json',report)
    console.log(`PASS pure Lin layout, ${sizes.length} screen sizes x ${casesPerSize} cases = ${samples} inputs per target (Windows x64, WASM)`,report)
} finally { tmp.close() }
