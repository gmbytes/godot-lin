// Verify a standalone copy of an existing game. No scaffolding, no remote publishing.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {readZip,writeZip} from '../../tools/shared/archive.mjs'
import {root,temporary,write,inside,spec,digest,files,json,read,sha,save} from '../../tools/shared/host.mjs'
import {paths,generated} from '../../tools/editor/preview.mjs'

const [id,...opts]=(process.env.LIN_ARGS||'').trim().split(/\s+/)
assert(opts.length===0 || opts.length===1 && opts[0]==='--wechat','just test-sdk <game> [--wechat]')
const game=paths(id)
const tmp=temporary('bin/cache','sdk_')
const dir=tmp.dir+'/repo'
const sdk=dir+'/thirdparty/godot-lin'
const run=(args,match)=>{
    const child=spawnSync('just',args,{cwd:dir,windowsHide:true,encoding:'utf8',timeout:240000,
        env:{...process.env,LIN_RELEASE_CHANNEL:'local',LIN_GAME_WECHAT_APPID:'touristappid',LIN_GAME_WEB_TEMPLATE:'bin/deps/templates/lin_compact_2d',APPDATA:dir+'/bin/appdata'}})
    if(child.error) throw child.error
    const log=child.stdout+child.stderr
    if(match) {
        assert.notEqual(child.status,0,args.join(' '))
        assert.match(log,match)
    } else assert.equal(child.status,0,log)
    console.log((match?'REJECT ':'PASS ')+args.join(' '))
    return log
}
// 独立构造框架变更样本，校验升级程序实际遵循锁文件中的摘要。
function kit(vendor,version,mutate) {
    const old=vendor+'/framework-0.0.1'
    const items=[...readZip(old+'.zip')].map(([name,entry])=>[name,entry.read()])
    mutate(items)
    const base=vendor+'/framework-'+version
    writeZip(base+'.zip',items)
    const sum=prefix=>sha(items.filter(([name])=>name.startsWith(prefix+'/')).sort(([a],[b])=>a<b?-1:a>b?1:0)
        .map(([name,bytes])=>name+'\0'+sha(bytes)).join('\n'))
    const lock=json(old+'.json')
    lock.components.framework=sum('framework')
    save(base+'.json',{...lock,version,files:items.length,sha256:digest(base+'.zip')})
}
const hashGame=base=>new Map([...files(base,name=>generated(name) ||
    name==='keys' || name.startsWith('bin/') && name!=='bin/config' && !name.startsWith('bin/config/') ||
    name.startsWith('thirdparty/godot-lin/') && name!=='thirdparty/godot-lin/framework_rules.md')].map(([file,name])=>[file,digest(name)]))
const before=hashGame(game)
try {
    const bundle=process.argv[2]
    for(const [name,entry] of readZip(bundle)) {
        assert(!/^(?:(?:keys|data|examples|games|framework|plugins|vendor|bootstrap)\/|bin\/(?!config\/))/.test(name))
        write(inside(dir,dir+'/'+name),entry.read())
    }
    fs.mkdirSync(dir+'/bin/deps/downloads',{recursive:true})
    for(const tool of [spec.lin,spec.godot,spec.wabt,spec.brotli]) {
        const file='/bin/deps/downloads/'+path.basename(tool.windows_url)
        if(fs.existsSync(root+file)) fs.copyFileSync(root+file,dir+file)
    }
    // Windows and Web must work without a source checkout or locally rebuilt compiler.
    const compilerSource=dir+'/bin/deps/sources/lin_'+spec.lin.version.replaceAll('.','_')
    const src=dir
    const rules=sdk+'/framework_rules.md'
    const gameRules=game+'/framework_rules.md'
    assert.equal(read(rules),read(fs.existsSync(gameRules)?gameRules:'docs/framework_rules.md'))
    assert(read(dir+'/README.md').includes('](thirdparty/godot-lin/framework_rules.md)'))
    write(rules,read(rules)+'\n团队补充约定\n')
    const old=hashGame(src)
    const vendor=sdk+'/vendor'
    const active=()=>json(sdk+'/framework.lock.json').version
    run(['setup','--core'])
    for(const name of ['games','docs','framework','plugins','bootstrap','vendor','tests/runtime','framework.lock.json','framework_rules.md'])
        assert(!fs.existsSync(dir+'/'+name),name)
    assert(fs.existsSync(sdk+'/tests/runtime/common.lin'))
    assert.equal(digest(sdk+'/framework/license.txt'),digest('LICENSE'))
    assert.equal(json(sdk+'/framework.lock.json').lin,spec.lin.version)
    const compilerVersion='lin '+spec.lin.version+' (x86_64-windows)'
    assert(run(['lin','version']).split(/\r?\n/).includes(compilerVersion),compilerVersion)
    // Run the public entry point twice in sequence. A compiler cache or a probe
    // in the locked plugin tree makes even a clean SDK fail its next command.
    const binding=sdk+'/plugins/godot-lin-binding'
    if(fs.existsSync(sdk+'/plugins/godot-lin-for-mini-game/lin.toml')) run(['plugin'])
    const unit=run(['unit'])
    assert.match(unit,/BINDING_PASS wasm32-none/)
    assert.match(unit,/PASS x86_64-windows --bare without hosted\.lin/)
    for(const folder of ['.lin','bin']) assert(!fs.existsSync(binding+'/'+folder),folder)
    for(const project of ['tools/workspace','tools/editor','plugins/godot-lin-binding/tools/bindgen','plugins/godot-lin-for-mini-game'])
        assert(!fs.existsSync(sdk+'/'+project+'/.lin/cache'),project+' wrote to the locked SDK')
    run(['check'])
    const pluginSource=binding+'/src/resources.lin'
    const originalPlugin=read(pluginSource)
    write(pluginSource,originalPlugin+'\n')
    run(['check'],/Local SDK modification: plugins\/godot-lin-binding\/src\/resources\.lin/)
    write(pluginSource,originalPlugin)
    run(['validate'])
    run(['index'])
    const views=dir+'/bin/games/'+id+'/generated/ui/'
    const indexed=read(views+'manifest.json')
    run(['gen-view'])
    assert.equal(read(views+'manifest.json'),indexed)
    const viewFiles=[...files(views)].map(([name])=>name).filter(name=>name.endsWith('.lin'))
    assert(viewFiles.includes('src/ui/generated_views.lin')&&viewFiles.includes('services/generated_views.lin'))
    assert(viewFiles.includes('src/generated_ui_dispatch.generated.lin'))
    const inventory=json(views+'manifest.json')
    assert.equal(inventory.marker,'@lin')
    for(const page of inventory.pages) {
        assert(fs.existsSync(src+'/'+page.scene) && fs.existsSync(src+'/'+page.source))
        if(page.nodes.length) assert(viewFiles.includes('src/ui_'+page.feature+'/ui_'+page.page+'.generated.lin'),page.page)
    }
    for(const file of viewFiles)
        assert.match(read(views+file),/^@file:NoGC$/m)
    run(['index',id])
    run(['editor'])
    if(fs.existsSync(src+'/tests/editor.json')) run(['test-editor'])
    run(['test'])
    assert(!fs.existsSync(compilerSource),'Windows unexpectedly compiled a custom Lin toolchain')
    const packageRoot=dir+'/bin/games/'+id+'/windows_x86_64/source'
    assert(fs.existsSync(packageRoot+'/lin.toml'),'expected generated package')
    for(const file of viewFiles)
        assert.equal(digest(views+file),digest(packageRoot+'/'+file),'SDK build used stale UI code')
    for (const [file,absolute] of files(packageRoot)) {
        if (path.basename(file)!=='lin.toml') continue
        assert.equal(read(absolute).match(/^lin\s*=\s*"=([^"]+)"/m)?.[1],spec.lin.version,file)
    }
    const gameFile=src+'/game.json'
    const config=json(gameFile)
    if (['ui_mount','settings','confirm','loading','retry'].every(name=>config.features?.includes(name))) {
        const saved=digest(gameFile)
        const profile=dir+'/bin/games/'+id+'/windows_x86_64/source/services/generated_features.lin'
        const normal=read(profile)
        assert(normal.includes('CAP_ENTITIES: I32 = '+(config.capacity?.entities??64)+'\n'))
        const log=run(['services','--stress'])
        assert.match(log,/SERVICES_RESULT PASS checks=\d+ failures=0/)
        const limits=read(dir+'/bin/games/'+id+'/stress/windows_x86_64/source/services/generated_features.lin')
        assert.match(limits,/CAP_ENTITIES: I32 = 1024\b/)
        assert.match(limits,/CAP_MOUNTS: I32 = 127\b/)
        assert.equal(read(profile),normal,'stress changed the normal build')
        assert.equal(digest(gameFile),saved,'stress changed the game manifest')
    }
    assert(!fs.existsSync(dir+'/examples'))
    run(['test-layout'])
    const layout=fs.existsSync(src+'/tests/layout.json')
    const replay=fs.existsSync(src+'/tests/replay.json')
    if(layout) run(['test-layout',id])
    if(replay) run(['replay'])
    if(layout && replay && fs.existsSync(src+'/tests/fixture.lin')) {
        const report=dir+'/bin/reports/'+id
        const snapshot=json(report+'_layout.json').fixture_sha256
        assert.match(snapshot,/^[a-f0-9]{64}$/)
        assert.equal(json(report+'_replay.json').fixture_sha256,snapshot,'replay and layout must use the same scene')
        console.log('PASS matching scene fixtures',snapshot)
    }
    if(opts.includes('--wechat')) {
        // Do not touch the developer's imported project, AppID or QA state.
        const engine='bin/deps/templates/lin_compact_2d'
        const local=process.env.LIN_GAME_WEB_TEMPLATE || engine
        fs.mkdirSync(dir+'/'+engine,{recursive:true})
        for (const name of ['engine.json','godot.zip','godot_copyright.txt'])
            fs.copyFileSync(local+'/'+name,dir+'/'+engine+'/'+name)
        // The exporter always decompresses and checks a cached WASM payload.
        // Reuse only the content-addressed compressed bytes, never IDE state.
        const wasm=readZip(dir+'/'+engine+'/godot.zip').get('godot.wasm').read()
        const file='bin/cache/godot-'+sha(wasm)+'.wasm.br'
        if (fs.existsSync(file)) write(dir+'/'+file,fs.readFileSync(file))
        run(['device','-p','wechat'])
        const sim=run(['wechat-targets','--simulate'])
        assert.match(sim,/PASS WeChat QA simulation: 4 boots/)
        console.log(sim.split(/\r?\n/).find(line=>line.includes('PASS WeChat QA simulation: 4 boots')))
        console.log('PASS isolated WeChat QA simulation and backup recovery')
    }
    // A stale source cache is irrelevant to Windows validation. The candidate
    // must use the checked SDK archive even when this is not a Git checkout.
    fs.mkdirSync(compilerSource+'/.git',{recursive:true})
    write(compilerSource+'/.git/offline-test','untouched')
    // Upgrade a real shared page along with a service. The game-owned theme and
    // text controller must survive both switches, and the old scene returns on rollback.
    const page='ui/pages/settings/settings.tscn'
    const shared='framework/game/ui/assets/'+page.slice(3), generatedPage=src+'/godot/addons/godot_lin/'+page
    const features=json(src+'/game.json').features || []
    const hasSettings=features.includes('settings')
    const hasMount=features.includes('ui_mount')
    const shell='framework/game/ui/assets/mount/ui_root.tscn'
    const generatedRoot=src+'/godot/addons/godot_lin/ui/mount/ui_root.tscn'
    const initialRoot=read(sdk+'/'+shell)
    const updatedRoot=initialRoot.replace('layer = 10','layer = 10\nmetadata/sdk_revision = 2')
    assert.notEqual(initialRoot,updatedRoot)
    if(hasMount) assert.equal(read(generatedRoot),initialRoot)
    const originalPage=read(sdk+'/'+shared)
    const updatedPage=originalPage.replace('text = "Settings"','text = "Settings (updated)"')
    assert.notEqual(originalPage,updatedPage)
    if(hasSettings) assert.equal(read(generatedPage),originalPage)
    kit(vendor,'0.0.2',all=>{
        all.find(([name])=>name===shared)[1]=Buffer.from(updatedPage)
        all.find(([name])=>name===shell)[1]=Buffer.from(updatedRoot)
        all.push(['framework/game/services/diagnostics/upgrade_probe.lin',Buffer.from('@file:NoGC\npub fun SdkUpgradeProbe() -> I32 { 2 }\n')])
    })
    const report=run(['upgrade-framework','0.0.2'])
    assert(report.includes('upgrade_probe.lin') && report.includes(shared) && report.includes(shell))
    assert.equal(active(),'0.0.1')
    const changed=sdk+'/framework/features.json'
    const original=read(changed)
    write(changed,original+'\n')
    run(['upgrade-framework','0.0.2','--apply'],/Local SDK modification/)
    assert.equal(read(changed),original+'\n')
    write(changed,original)
    run(['upgrade-framework','0.0.2','--apply'])
    assert.equal(active(),'0.0.2')
    assert(!fs.readdirSync(dir+'/bin/sdk').some(name=>name.startsWith('tmp_') && fs.existsSync(dir+'/bin/sdk/'+name+'/candidate/bin/deps/sources')),
        'Windows SDK validation must not fetch or clone compiler sources')
    assert(fs.existsSync(sdk+'/framework/game/services/diagnostics/upgrade_probe.lin'))
    if(hasSettings || hasMount) {
        run(['test'])
        if(hasSettings) assert.equal(read(generatedPage),updatedPage)
        if(hasMount) assert.equal(read(generatedRoot),updatedRoot)
        assert.deepEqual(hashGame(src),old)
    }
    kit(vendor,'0.0.3',all=>all.push(['framework/game/ui/invalid.lin',Buffer.from('import src.gameplay\n')]))
    run(['upgrade-framework','0.0.3','--apply'],/needs @file:NoGC|depends on game/)
    assert.equal(active(),'0.0.2')
    const bad=vendor+'/framework-0.0.3.zip'
    fs.appendFileSync(bad,'tamper')
    run(['upgrade-framework','0.0.3'],/modified SDK archive/)
    run(['rollback-framework','--apply'])
    assert.equal(read(compilerSource+'/.git/offline-test'),'untouched')
    assert.equal(active(),'0.0.1')
    assert(!fs.existsSync(sdk+'/framework/game/services/diagnostics/upgrade_probe.lin'))
    if(hasSettings || hasMount) {
        run(['test'])
        if(hasSettings) assert.equal(read(generatedPage),originalPage)
        if(hasMount) assert.equal(read(generatedRoot),initialRoot)
        console.log('PASS shared UI scenes propagated on rebuild and restored on rollback', {hasMount,hasSettings})
    }
    assert.deepEqual(hashGame(src),old)
    assert.deepEqual(hashGame(game),before)
    console.log('PASS isolated Windows restore, build, guarded upgrade and rollback. Authored files unchanged.')
} finally { tmp.close() }
