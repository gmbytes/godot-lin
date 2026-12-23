import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {readZip,writeZip} from '../tools/shared/archive.mjs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {generateKeyPairSync,sign} from 'node:crypto'
import {save,write,read,inside,temporary,exists,spec,files,root,sdkPrefix,json,digest,engine} from '../tools/shared/host.mjs'
import {fingerprints,pluginVersion} from './platforms/wechat_check.mjs'
import {focusedGame,gameBounds,targetReady,rotationTrace} from './platforms/android_window.mjs'

test('Android QA waits for rotation and only uses the focused primary game window',()=>{
    const pkg='org.example.game.device'
    const focus='Window{abc u0 '+pkg+'/Game}'
    const display=(size,owner=focus)=>'  Display: mDisplayId=0 (organized)\n    init=1440x3200 cur='+size+'\n  mCurrentFocus='+owner
    const external='  Display: mDisplayId=2\n    cur=1080x2400\n  mCurrentFocus='+focus+'\n'
    const windows='  Window #2 '+focus.replace('abc','old')+':\n    mDisplayId=0 mFrame=[0,0][1200,720]\n'+
        '  Window #3 '+focus+':\n    mDisplayId=0\n    Frames: frame=[48,0][2400,1080]\n    isVisible=true'
    const portrait=focusedGame(display('1080x2400'),pkg)
    const landscape=focusedGame(external+display('2400x1080'),pkg)
    assert.equal(gameBounds(portrait,windows,true),null)
    assert.equal(gameBounds(landscape,windows.replace('2400,1080','1080,2400'),true),null)
    assert.deepEqual(gameBounds(landscape,windows,true),[48,0,2400,1080])
    assert.deepEqual(gameBounds(portrait,windows.replace('2400,1080','1080,2400'),false),[48,0,1080,2400])
    assert.equal(gameBounds(landscape,windows.replace('isVisible=true','isVisible=false'),true),null)
    assert.equal(gameBounds(landscape,windows.replace('abc','stale'),true),null)
    assert.equal(gameBounds(landscape,windows.replace('2400,1080','2401,1080'),true),null)
    assert.throws(()=>focusedGame(external+display('2400x1080','Window{def u0 other/Game}'),pkg),/lost focus/)
    const stale='UI_LAYOUT version=1\nUI_TARGET go 2000 900 2400 1080\nUI_LAYOUT version=2\n'
    assert(!targetReady(stale,'go',true))
    assert(!targetReady(stale,'go',false))
    const fresh=stale+'I godot : UI_TARGET go 900 2000 1080 2400\n'
    assert(targetReady(fresh,'go',false))
    assert(!targetReady(fresh,'go',true))
})

test('VS Code offers all just new screen modes and keeps the landscape default',()=>{
    const {tasks,inputs}=json(sdkPrefix+'godot_lin.code-workspace').tasks
    const mode=inputs.find(input=>input.id==='orientation')
    assert.deepEqual(mode.options,['landscape','portrait','auto'])
    assert.equal(mode.default,'landscape')
    const action=tasks.find(task=>task.command==='just' && task.args?.[0]==='new')
    assert.deepEqual(action.args.slice(-2),['--orientation','${input:orientation}'])
})

function sandbox(t) {
    const work = temporary('bin/cache','case_')
    t.after(()=>work.close())
    return work.dir
}

function updateExternal(game,options=[],failure) {
    const child=spawnSync('just',['update-framework',game,...options],
        {cwd:root,windowsHide:true,encoding:'utf8',timeout:120000})
    if(child.error) throw child.error
    const log=child.stdout+child.stderr
    if(failure) {
        assert.notEqual(child.status,0,log)
        assert.match(log,failure)
    } else assert.equal(child.status,0,log)
    return log
}

test('external updates refuse unowned directories, links and unsafe key paths',
    {skip:process.env.LIN_TEST_SOURCE==='standalone'},t=>{
    const tmp=sandbox(t), game=tmp+'/client with spaces'
    save(game+'/game.json',{product:'detached_game'})
    write(game+'/godot/addons/godot_lin/mine.txt','unmanaged')
    const before=fingerprints(game)
    updateExternal(game,['--apply'],/Unmanaged editor files/)
    updateExternal(game,['--apply','--key-dir','keys/../other'],/under keys/)
    const alias=tmp+'/alias'
    fs.symlinkSync(game,alias,'junction')
    try { updateExternal(alias,[],/Refusing link/) }
    finally { fs.unlinkSync(alias) }
    assert.deepEqual(fingerprints(game),before)
})

test('standalone root rehearsal requires one unambiguous game and never rewrites a version lock',
    {skip:process.env.LIN_TEST_SOURCE==='standalone'},t=>{
    const tmp=sandbox(t), project=tmp+'/独立游戏/client tree', rel=path.relative(root,project)
    save(project+'/framework.lock.json',{version:'1.2.3'})
    for (const id of ['demo_a','demo_b']) save(project+'/games/'+id+'/game.json',{product:id})
    const before=fingerprints(project)
    updateExternal(rel,[],/Multiple games/)
    updateExternal(rel,['--apply'],/Locked project/)
    assert.deepEqual(fingerprints(project),before)
    save(project+'/games/demo_a/game.json',{product:'wrong_id'})
    updateExternal(rel,[],/Game ID does not match/)
})

test('a moved game can rehearse, update and keep its identity without leaking private files',
    {skip:process.env.LIN_TEST_SOURCE==='standalone'||!exists(engine)},t=>{
    const tmp=sandbox(t),game=tmp+'/目录/client & game',id='detached_game'
    const editor=game+'/godot',addon=editor+'/addons/godot_lin',pkg=addon+'/packages'
    const sdk=tmp+'/目录/client project', relocated=tmp+'/新位置/renamed game'
    const created=spawnSync('just',['new',id,'--output',path.relative(root,sdk)],{cwd:root,windowsHide:true,encoding:'utf8',timeout:90000})
    if(created.error) throw created.error
    assert.equal(created.status,0,created.stdout+created.stderr)
    const locked=fingerprints(sdk)
    fs.mkdirSync(path.dirname(inside(tmp,relocated)),{recursive:true})
    fs.renameSync(inside(tmp,sdk),inside(tmp,relocated))
    const checked=updateExternal(path.relative(root,relocated))
    assert.match(checked,/FRAMEWORK_RESULT PASS/)
    assert.match(checked,/Check only/)
    assert.deepEqual(fingerprints(relocated),locked)
    updateExternal(path.relative(root,relocated),['--apply'],/Locked project/)
    fs.mkdirSync(inside(tmp,game))
    for (const name of ['game.json','game','godot','hot','resources','tests'])
        fs.renameSync(inside(relocated,relocated+'/'+name),inside(game,game+'/'+name))
    write(game+'/framework_rules.md',read(relocated+'/thirdparty/godot-lin/framework_rules.md'))
    write(game+'/docs/note.md','authored')
    write(game+'/framework_rules.md',read(game+'/framework_rules.md')+'\n团队补充约定\n')
    write(editor+'/.godot/local','cache')
    // The Godot editor saves the default horizontal orientation implicitly.
    const displayFile=editor+'/project.godot'
    write(displayFile,read(displayFile).replace('window/handheld/orientation=0',''))
    const original=fingerprints(game)
    const verifyOriginal=()=>{
        for(const [file,sum] of Object.entries(original)) assert.equal(digest(game+'/'+file),sum,file)
    }
    const rehearsal=updateExternal(path.relative(root,game))
    assert.match(rehearsal,/FRAMEWORK_RESULT PASS/)
    assert.match(rehearsal,/Check only/)
    assert.deepEqual(fingerprints(game),original)
    const report='bin/reports/framework/'+id+'/verification.json'
    assert.equal(json(report).scene_sha256,digest('plugins/godot-lin-binding/src/scene.lin'))
    assert.equal(json(report).test_key,true)
    assert.equal(json(report).lin,spec.lin.version)
    const apply=['--apply','--key-dir','keys/tests/external/'+id]
    updateExternal(game,apply)
    verifyOriginal()
    assert.equal(json(addon+'/identity.json').game,id)
    assert.equal(json(addon+'/identity.json').build,digest(addon+'/bin/game.dll'))
    const previous=digest(pkg+'/manifest.json'),key=digest(addon+'/public.txt')
    const asset='resources/config/plain.json'
    write(game+'/'+asset,read(game+'/'+asset)+'\n')
    original[asset]=digest(game+'/'+asset)
    updateExternal(game,apply)
    verifyOriginal()
    assert.notEqual(digest(pkg+'/manifest.json'),previous)
    assert.equal(digest(addon+'/public.txt'),key)
    const backups=game+'/bin/framework_updates'
    for(const batch of fs.readdirSync(backups)) assert.equal(read(backups+'/'+batch+'/.gitignore').trim(),'*')
    assert(fs.readdirSync(backups).some(name=>{
        const file=backups+'/'+name+'/previous/addons/godot_lin/packages/manifest.json'
        return exists(file)&&digest(file)===previous
    }))
    // Simulate a valid local build signed outside this workspace. No private key on disk.
    const keys=generateKeyPairSync('rsa',{modulusLength:2048})
    write(addon+'/public.txt',keys.publicKey.export({type:'spki',format:'pem'}))
    write(pkg+'/manifest.sig',sign('sha256',fs.readFileSync(pkg+'/manifest.json'),keys.privateKey))
    const signed=fingerprints(game)
    updateExternal(game,apply,/Signing key mismatch/)
    assert.deepEqual(fingerprints(game),signed)
    const invalid=game+'/game/bootstrap/main.lin'
    write(invalid,read(invalid)+'\ninvalid lin source\n')
    const edited=fingerprints(game)
    const failed=updateExternal(game,[],/Failed:/)
    const work=failed.match(/bin\/games\/tmp_\d+/)?.[0]
    assert(work&&!exists(work),failed)
    assert.deepEqual(fingerprints(game),edited)
})

function mounted(game) {
    assert(json(game+'/game.json').features.includes('ui_mount'))
    const main=read(game+'/godot/main.tscn')
    assert.match(main,/name="SceneRoot" type="Node2D" parent="\."/)
    assert.match(main,/name="UIRoot" parent="\." instance=ExtResource/)
    assert.match(main,/name="Runtime" type="LinHost" parent="\."/)
    const hud=read(game+'/godot/features/battle/ui_hud.tscn')
    assert.match(hud,/path="res:\/\/addons\/godot_lin\/ui\/mount\/ui_root\.tscn"/)
    assert.match(hud,/name="UIRoot" instance=ExtResource/)
    return hud
}

function checkHostPackage(entries) {
    const sources=['native.lin','web.lin','session.lin','config.lin','controls.lin','ui_callbacks.lin','bytecode.lin',
        'preset.lin','empty_cfg/lin.toml','empty_cfg/src/tables.lin']
    for(const name of sources) assert(entries.has('framework/host/'+name),name)
    const directories=new Set([...entries.keys()].filter(key=>/^framework\/[^/]+\//.test(key)).map(key=>key.split('/')[1]))
    assert.deepEqual([...directories].sort(),['bindings','game','host','platforms'])
}

function independentGame(game) {
    const standalone=exists(game+'/justfile')
    const rules=standalone ? 'thirdparty/godot-lin/framework_rules.md' : 'framework_rules.md'
    assert.equal(read(game+'/'+rules),read(sdkPrefix+'docs/framework_rules.md'))
    if(standalone) {
        for(const name of ['games','framework','plugins','tools','docs','vendor','bootstrap','framework_rules.md','framework.lock.json','tests/runtime'])
            assert(!exists(game+'/'+name),name)
        assert(exists(game+'/thirdparty/godot-lin/framework.lock.json'))
    }
    const editor=json(game+'/tests/editor.json')
    const entry=read(game+'/game/bootstrap/main.lin')
    for (const field of ['hover','definition','completion']) assert(entry.includes(editor[field]),field)
    assert.equal(json(game+'/game.json').require_tables,false)
    assert(!exists(game+'/bin/config'))
    assert.match(read(game+'/game/bootstrap/main.lin'),/ValidateTables\(tables: \^cfg\.Tables\) -> Bool \{ true \}/)
    const scene=read(game+'/godot/main.tscn')
    assert.match(scene,/res:\/\/addons\/godot_lin\/ui\/mount\/ui_root\.tscn/)
    assert.deepEqual([...scene.matchAll(/\[node name="([^"]+)"/g)].map(m=>m[1]),['Game','SceneRoot','UIRoot','Runtime'])
    assert(!exists(game+'/ui.json'))
    for (const dir of ['game/common','game/features','godot/common','godot/features']) assert.deepEqual(fs.readdirSync(game+'/'+dir),['.keep'])
    for (const file of ['godot/features/battle/ui_hud.tscn','godot/view/target.tscn','game/gameplay/aim','game/ui/home.lin','resources/textures/star.png','resources/audio/point.wav'])
        assert(!exists(game+'/'+file),file)
    for(const dir of [game+'/game',game+'/godot',game+'/resources']) {
        for(const [name,file] of files(dir,p=>p.split('/').includes('.lin'))) {
            if(!/\.(lin|tscn|tres|godot|json)$/.test(name)) continue
            assert.doesNotMatch(read(file),/tower|battlefield|HudAction|Quick(Pick|Bloom|Solar)|%([A-Z]\w*Plot|Go|Wind|Frost|Flame|Pause|History|Initial|Bloom|Solar)|苔光防线|造塔|开波|选位|战报/i,file)
        }
    }
}

test('just new --output creates an isolated, locked game without overwriting a destination',
    {skip:process.env.LIN_TEST_SOURCE==='standalone'},t=>{
    const temp=sandbox(t), checkout=temp+'/checkout', game=temp+'/my_game'
    const source=process.env.LIN_TEST_SOURCE || 'bin/dist/lin_game_'+spec.lin.version.replaceAll('.','_')+'.zip'
    for(const [name,entry] of readZip(source)) write(inside(checkout,checkout+'/'+name),entry.read())
    // Use the installed compiler so the test never needs a network download.
    const lin='/bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64'
    fs.cpSync(root+lin,checkout+lin,{recursive:true})
    const execute=(args,error)=>{
        const child=spawnSync('just',args,{cwd:checkout,windowsHide:true,encoding:'utf8',timeout:90000})
        if(child.error) throw child.error
        const log=child.stdout+child.stderr
        if(!error) assert.equal(child.status,0,log)
        else {
            assert.notEqual(child.status,0,log)
            assert.match(log,error)
        }
    }
    const create=(args,error)=>execute(['new','my_game',...args],error)
    const args=['--orientation','portrait','--output','../my_game']
    create(args)
    const project=game, sdkDir=game+'/thirdparty/godot-lin', config=json(project+'/game.json')
    independentGame(project)
    assert.equal(config.product,'my_game')
    assert.equal(config.display.orientation,'portrait')
    assert.match(read(project+'/game/state/state.lin'),/tables:\s*\^cfg\.Tables/)
    assert.match(read(project+'/game/bootstrap/main.lin'),/NewGame\(root: godot\.Node, tables: \^cfg\.Tables\)/)
    assert.match(read(project+'/godot/project.godot'),/viewport_width=1080\r?\nwindow\/size\/viewport_height=1920/)
    assert.match(read(project+'/godot/project.godot'),/window\/handheld\/orientation=1/)
    assert(read(game+'/README.md').includes('](thirdparty/godot-lin/framework_rules.md)'))
    assert(read(game+'/AGENTS.md').includes('framework_rules.md'))
    assert.match(read(game+'/AGENTS.md'),/@lin/)
    assert.match(read(game+'/AGENTS.md'),/just gen-view/)
    assert(read(game+'/README.md').includes('bin/games/my_game/generated/ui/manifest.json'))
    assert.match(read(game+'/justfile'),/exec test my_game/)
    assert.match(read(game+'/justfile'),/exec gen-view my_game/)
    // The framework checkout keeps local games private. Its standalone SDK
    // must track the game but keep keys and all regenerated output private.
    const git=(args)=>spawnSync('git',args,{cwd:game,windowsHide:true,encoding:'utf8'})
    const init=git(['init','--quiet','--initial-branch=main'])
    assert.equal(init.status,0,init.stderr)
    const tracked=['thirdparty/godot-lin/framework_rules.md','thirdparty/godot-lin/framework.lock.json',
        'game.json','game/features/info/ui_info.lin','godot/features/info/ui_info.tscn','game/bootstrap/main.lin',
        'godot/main.tscn','hot/game_logic/.keep','thirdparty/godot-lin/vendor/framework-1.2.3.zip',
        'thirdparty/godot-lin/bootstrap/workspace/src/main.lin','tests/host/editor_ui.lin']
    const ignored=['godot/addons/godot_lin/ui/mount/ui_root.tscn','godot/addons/godot_lin/packages/manifest.json',
        'bin/config/data/catalog.json','bin/cache/a','keys/games/my_game/secret',
        'thirdparty/godot-lin/framework/lin.toml','thirdparty/godot-lin/tests/runtime/common.lin']
    const result=git(['check-ignore','--no-index','--',...tracked,...ignored])
    assert.equal(result.status,0,result.stderr)
    assert.deepEqual(result.stdout.trim().split(/\r?\n/),ignored)
    for(const file of ['thirdparty/godot-lin/bootstrap/workspace/src/main.lin','.gitignore','hot/game_logic/.keep'])
        assert(exists(game+'/'+file),file)
    const lock=json(sdkDir+'/framework.lock.json'), sdk=sdkDir+'/vendor/framework-'+lock.version
    assert.equal(lock.lin,spec.lin.version)
    assert.deepEqual(json(sdkDir+'/bootstrap/dependencies.json').lin,spec.lin)
    assert.equal(read(sdkDir+'/bootstrap/lin.just'),read('tools/just/lin.just'))
    assert.equal(digest(sdk+'.zip'),lock.sha256)
    assert.deepEqual(json(sdk+'.json'),lock)
    const kit=readZip(sdk+'.zip')
    assert.equal(kit.get('docs/framework_rules.md').read().toString(),read(sdkDir+'/framework_rules.md'))
    checkHostPackage(kit)
    assert(kit.has('sdk.just') && kit.has('plugins/godot-lin-binding/src/scene.lin'))
    assert(kit.has('plugins/godot-lin-binding/tools/bindgen/host_api.lin'))
    assert(![...kit.keys()].some(key=>key.startsWith('tests/bench_api/')))
    assert.doesNotMatch(kit.get('tools/readme.md').read().toString(),/\]\(\.\.\/tests\/bench_api\//)
    const perfDoc=kit.get('docs/godot_api_performance.md').read().toString()
    assert.doesNotMatch(perfDoc,/\]\(\.\.\/(tests\/bench_api|examples)\//)
    assert(perfDoc.includes('/blob/main/tests/bench_api/profile.lin)'))
    for(const name of kit.keys()) assert(!/^(keys|bin|games|examples|data)\//.test(name),name)
    for(const file of ['games/my_game','bin/editor/projects.json','bin/dist','keys'])
        assert(!exists(checkout+'/'+file),file)
    write(sdkDir+'/framework_rules.md','keep team rules')
    write(project+'/game.json','keep my edits')
    create(args,/Output already exists/)
    assert.equal(read(project+'/game.json'),'keep my edits')
    assert.equal(read(sdkDir+'/framework_rules.md'),'keep team rules')
    create(['--output'],/missing value/)
    create(['--output','..','--output','../other'],/cannot be passed more than once/)
    create(['--output','../wrong','extra'],/extra argument/)
    create(['--output',''],/Specify --output/)
    assert(!exists(temp+'/wrong') && !exists(temp+'/wrong extra'))
    create(['--output','../NUL.txt'],/Invalid --output/)
    create(['--output','../my_game/justfile'],/Output already exists/)
    const alias=temp+'/alias'
    fs.symlinkSync(game,alias,'junction')
    try { create(['--output','../alias/hidden'],/Refusing link/) }
    finally { fs.unlinkSync(alias) }
    assert(!exists(game+'/hidden'))
    const landscape=temp+'/目录/second game - desktop'
    create(['--output','../目录/nested/../second game - desktop'])
    independentGame(landscape)
    assert.equal(json(landscape+'/game.json').display.orientation,'landscape')
    assert.deepEqual(json(landscape+'/thirdparty/godot-lin/framework.lock.json'),lock)
    const rotating=temp+'/rotating'
    create(['--orientation','auto','--output',path.resolve(rotating)])
    const auto=rotating
    independentGame(auto)
    assert.equal(json(auto+'/game.json').display.orientation,'auto')
    const settings=read(auto+'/godot/project.godot')
    assert.match(settings,/viewport_width=1920\r?\nwindow\/size\/viewport_height=1080/)
    assert.match(settings,/window\/handheld\/orientation=6\r?\n\r?\n\[input_devices\]\r?\nsensors\/enable_gravity=true\r?\nsensors\/enable_accelerometer=true/)
    // A workspace game also builds the editor index. Reuse the real API dump
    // when available and keep the validation cases runnable with only Lin.
    const local=checkout+'/games/my_game'
    const dumps=['bin/godot-api/extension_api.json','bin/godot-api/gdextension_interface.json']
    if (dumps.every(file=>exists(file))) {
        for (const file of dumps) write(checkout+'/'+file,fs.readFileSync(file))
        create(['--orientation','auto'])
        independentGame(local)
        const inventory=json(checkout+'/bin/games/my_game/generated/ui/manifest.json')
        assert.deepEqual(inventory.pages,[])
        assert(inventory.signals.Button.some(h=>h.signal==='pressed'))
        assert(inventory.sharedPages.some(p=>p.request==='SettingsPage'))
        for (const name of ['game.json','godot/project.godot'])
            assert.equal(read(local+'/'+name),read(auto+'/'+name))
        assert.match(read(checkout+'/bin/editor/projects.json'),/games\/my_game\//)
        const pairs=json(checkout+'/bin/editor/projects.json').projects.flat()
        const sources=new Map(pairs)
        assert(sources.has('framework/host/empty_cfg/src/tables.lin'))
        const compiled=new Map(json(checkout+'/bin/games/my_game/editor/windows_x86_64/source_map.json'))
        for(const [input,output] of Object.entries({session:'session',controls:'controls',config:'config',native:'host',bytecode:'policy'})) {
            const target='src/_'+output+'.lin', src='framework/host/'+input+'.lin'
            assert.equal(compiled.get(target),src)
            assert(sources.get(src)?.endsWith('/source/'+target),src)
        }
        // A clean checkout has the demo's sources, but no exported tables.
        if (exists(checkout+'/examples/tower/game.json')) {
            execute(['index'])
            const mappings=read(checkout+'/bin/editor/projects.json')
            assert.match(mappings,/games\/my_game\//)
            assert.doesNotMatch(mappings,/examples\/tower\//)
            execute(['index','tower'],/Missing .*catalog\.json.*just export/)
            assert.equal(read(checkout+'/bin/editor/projects.json'),mappings)
        }
    } else {
        for(const file of ['game','game.json','godot','hot','resources','tests'])
            fs.cpSync(auto+'/'+file,local+'/'+file,{recursive:true})
    }
    execute(['validate','my_game'])
    const cfg=json(local+'/game.json')
    save(local+'/game.json',{...cfg,features:cfg.features.filter(item=>item!=='ui_mount')})
    execute(['validate','my_game'],/Automatic rotation requires ui_mount/)
    delete cfg.features
    save(local+'/game.json',cfg)
    execute(['validate','my_game'],/Automatic rotation requires ui_mount/)
})

test('Tower verification distinguishes missing, malformed and explicitly unselected logs',
    {skip:process.env.LIN_TEST_SOURCE==='standalone'||!exists('examples/tower')},t=>{
    const dir=sandbox(t)
    for(const file of ['justfile','tools/just/lin.just','plugins/third-party/dependencies.json',
        'examples/tower/tools/verify.lin','examples/tower/tests/wasm.json'])
        write(dir+'/'+file,read(file))
    const lin='/bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64'
    fs.cpSync(root+lin,dir+lin,{recursive:true})
    const logs=dir+'/bin/games/tower/'
    const waves=json('examples/tower/tests/wasm.json').filter(row=>row.command[0]===51)
        .map(({view})=>'TOWER_WAVE '+[2,1,3,4,5,6].map(i=>view[i]).join(' ')).join('\n')
    const good=waves+'\nTOWER_RESULT PASS failures=0\n'
    write(logs+'windows_x86_64/native_test.log',good)
    write(logs+'web_wasm32/web_test.log',good)
    write(logs+'linux_x86_64/packaged.log','incomplete run\n')
    function verify(platform,expected,success=false) {
        const args=platform?['-p',platform]:[]
        const child=spawnSync('just',['verify-tower',...args],{cwd:dir,windowsHide:true,encoding:'utf8',timeout:30000})
        if(child.error) throw child.error
        const log=child.stdout+child.stderr
        assert.equal(child.status===0,success,log)
        assert.match(log,expected)
    }
    verify('windows,web',/PASS 2 runs with 8 waves each/,true)
    verify('',/Incomplete log/)
    verify('windows,linux',/Incomplete log/)
    verify('windows,wechat',/Missing log/)
    verify('windows,windows',/repeated platform/)
    verify('../other',/Unknown/)
    write(logs+'linux_x86_64/packaged.log',good)
    verify('',/PASS 3 runs with 8 waves each/,true)
})

test('rotation QA requires completed layouts and discards duplicate size callbacks',()=>{
    const upright='UI_LAYOUT version=2 turn=0 portrait=true\nUI_TARGET go 500 1700 1080 2400\n'
    const sideways='UI_LAYOUT version=3 turn=1 portrait=false\nUI_TARGET go 100 1800 1080 2400\n'
    const last='UI_LAYOUT version=4 turn=0 portrait=true\n'
    const log=upright+upright+sideways+last
    assert.deepEqual(rotationTrace(log,2).map(r=>r.portrait),[true,false])
    assert.deepEqual(rotationTrace(log+'UI_TARGET go 500 1700 1080 2400\n',3).map(r=>r.portrait),[false,true])
    assert.throws(()=>rotationTrace(sideways.replace('turn=1','turn=0'),0),/Inconsistent/)
    assert.throws(()=>rotationTrace(upright.replace('500 1700','500 2800'),0),/Inconsistent/)
})

test('Lin install checks the pinned source and release URL even with a cached SDK',t=>{
    const dir=sandbox(t), manifest=dir+'/dependencies.json'
    const name='lin-'+spec.lin.version+'-windows-x86_64'
    const home='/bin/deps/toolchains/'+name
    const origin='https://github.com/linlang-dev/lin'
    assert.equal(spec.lin.repository,origin+'.git')
    assert.equal(spec.lin.windows_url,origin+'/releases/download/'+spec.lin.version+'/'+name+'.zip')
    write(dir+'/justfile',"export LIN_ROOT := justfile_directory()\ndependencies := 'dependencies.json'\n"+read(sdkPrefix+'tools/just/lin.just'))
    for(const leaf of ['/bin/lin.exe','/editors/lin-'+spec.lin.version+'-vscode.vsix'])
        write(dir+home+leaf,fs.readFileSync(root+home+leaf))
    const install=override=>{
        save(manifest,{lin:{...spec.lin,...override}})
        const result=spawnSync('just',['install'],{cwd:dir,windowsHide:true,encoding:'utf8',timeout:15000})
        if(result.error) throw result.error
        return result
    }
    const good=install({})
    assert.equal(good.status,0,good.stderr)
    for(const field of ['repository','windows_url']) {
        const rejected=install({[field]:spec.lin[field].replace('github.com','githubXcom')})
        assert.notEqual(rejected.status,0)
        assert.match(rejected.stderr,/请检查 Lin (仓库|版本与下载)地址/)
    }
})

test('source package excludes credentials, generated files and SDKs',{skip:process.env.LIN_TEST_SOURCE==='standalone'},()=>{
    const entries = readZip(process.env.LIN_TEST_SOURCE || 'bin/dist/lin_game_'+spec.lin.version.replaceAll('.','_')+'.zip')
    const binding = 'plugins/godot-lin-binding/'
    for (const file of ['tools/bindgen/spatial.lin','tests/project/stage_3d.tscn','tests/probe/src/spatial.lin'])
        assert(entries.has(binding+file),file)
    assert(entries.has('tests/platforms/binding_scene.js'))
    for (const file of ['lin.toml','src/scene.lin','src/abi.lin','src/interface.lin','src/native.lin','src/instances.lin','src/lifecycle.lin','src/nodes.lin','src/web.lin','src/values.lin','src/tables.lin','src/codes.lin','src/routes.lin','src/hosted.lin','src/objects.lin','src/resources.lin','src/signals.lin','src/schema.json','tests/nogc.mjs','tests/compat.mjs','web/bridge.js','tests/project/cube.tres','tools/bindgen/main.lin','tools/bindgen/host_api.lin','tools/bindgen/host_web.lin','tests/probe/src/common.lin','tests/web.mjs'])
        assert(entries.has(binding+file),file)
    for (const name of entries.keys()) assert(!name.startsWith(binding+'bin/') && !name.startsWith(binding+'.git/'),name)
    for (const name of ['justfile','tools/sdk/bootstrap.toml','framework/bindings/ptrcall_native.lin','tools/workspace/lin.toml','tools/workspace/src/main.lin','tools/shared/host.mjs','tools/workspace/src/bundle.lin','framework/lin.toml','plugins/third-party/dependencies.json']) assert(entries.has(name),name)
    assert.match(entries.get('tools/workspace/lin.toml').read().toString(),/godot_bindgen\s*=/)
    assert.doesNotMatch(entries.get('tools/sdk/bootstrap.toml').read().toString(),/godot_bindgen/)
    for (const name of entries.keys()) assert(!/^(keys|bin|games)\/|\/\.git\/|\.pem$|\.keystore$/i.test(name),name)
    for (const name of entries.keys()) assert(!/\.(?:gd|gdc|gde)(?:\.uid)?$/i.test(name),name)
    checkHostPackage(entries)
    assert([...entries.keys()].every(name=>!name.startsWith('runtime/')))
    for (const name of ['main.lin','project.lin','host.lin','elf_entry.s']) assert(entries.has('tools/linker/'+name),name)
    assert(entries.has('tools/workspace/src/host_link.lin'))
    const miniManifest='plugins/godot-lin-for-mini-game/lin.toml'
    assert.equal(entries.has(miniManifest),exists(miniManifest))
    if(entries.has(miniManifest)) {
        const exporter=entries.get(miniManifest).read().toString()
        assert.equal('godot-lin-for-mini-game@'+exporter.match(/^version\s*=\s*"([^"]+)"/m)?.[1],pluginVersion)
    }
    for (const [name,entry] of entries) {
        assert(!/^framework\/platforms\/(?:native|apple)\/.*\.patch$/.test(name),name)
        if (name.endsWith('/lin.toml') || name==='tools/sdk/bootstrap.toml') {
            const version=entry.read().toString().match(/^lin\s*=\s*"=([^"]+)"/m)?.[1]
            assert.equal(version,spec.lin.version,name)
        }
    }
    assert(entries.has('tools/workspace/src/elf.lin'))
    assert(entries.has('tests/platforms/android_window.mjs'))
    assert(entries.has('tests/runtime/api_check/lin.toml'))
    assert(entries.has('tests/runtime/api_check/main.lin'))
    assert(![...entries.keys()].some(name=>name.startsWith('tests/bench_api/')), 'API benchmark fixtures must stay out of SDK and source bundles')
    const perfDoc=entries.get('docs/godot_api_performance.md').read().toString()
    assert.doesNotMatch(perfDoc,/\]\(\.\.\/tests\/bench_api\//)
    assert(perfDoc.includes('](../examples/tower/'))
    for(const name of entries.keys()) {
        assert(!/\/(?:godot\/framework|godot\/packages|godot\/addons\/godot_lin)\//.test(name),name)
        assert(!/\.(sh|ps1|cmd|bat|py)$/i.test(name),name)
    }
})

test('Godot bindings are separate from game services and checked with NoGC',()=>{
    const root = sdkPrefix+'plugins/godot-lin-binding/'
    assert.match(read(root+'lin.toml'),/^bare = true$/m)
    for (const file of fs.readdirSync(root+'src').filter(f=>f.endsWith('.lin'))) {
        const src=read(root+'src/'+file)
        assert.match(src,/^@file:NoGC$/m,file)
        assert.doesNotMatch(src,/\bGcHandle\b|\bimport (?:services|rules|std\.hot)\b/,file)
    }
    assert(!exists(sdkPrefix+'framework/godot_lin/generated/scene.lin'))
})

test('temporary paths must stay inside the workspace cache',()=>{
    assert.throws(()=>inside('bin','bin/../keys/file'))
    assert.throws(()=>temporary('keys'))
})

test('ZIP round trip with UTF-8 names and empty markers, invalid names and CRC',t=>{
    const file = sandbox(t)+'/export.zip'
    const entries = [['文本.txt',Buffer.from('hello')],['a/.keep',Buffer.alloc(0)]]
    const zip = writeZip(file,entries)
    for (const [name,data] of entries) assert.deepEqual(zip.get(name).read(),data)
    const raw = fs.readFileSync(file)
    raw[raw.indexOf(Buffer.from('504b0102','hex'))+16] ^= 1
    write(file,raw)
    assert.throws(()=>readZip(file).get('文本.txt').read())
    for (const name of ['../file','/file','C:/file','A/.KEEP'])
        assert.throws(()=>writeZip(file,[...entries,[name,Buffer.alloc(1)]]))
})

test('Tower routes UI through editable Godot scenes',()=>{
    for (const game of ['examples/tower']) {
        if (!exists(game)) continue
        const project=read(game+'/godot/project.godot')
        assert.match(project,/^window\/stretch\/mode="canvas_items"$/m)
        assert.match(project,/^window\/stretch\/aspect="expand"$/m)
        assert.match(mounted(game),/name="Settings" type="Button".*groups=\["@lin"\]/)
        for (const [name,file] of files(game+'/godot/features')) {
            if (/\/ui_\w+\.tscn$/.test(name)) {
                assert.doesNotMatch(read(file),/unique_name_in_owner/)
                assert(exists(game+'/game/features/'+name.replace(/\.tscn$/,'.lin')),name)
            }
        }
        for (const [name,file] of files(game+'/game',p=>p.split('/').includes('.lin'))) {
            if (!name.endsWith('.lin')) continue
            const code=read(file)
            assert.doesNotMatch(code,/\bgodot\.(?:Painter|Layer)\b|\b(?:draw_rect|draw_texture|draw_string|draw_circle)\b/,file)
            if (/^features\/\w+\/model(?:_\w+)?\.lin$/.test(name)) assert.doesNotMatch(code,/^import (?:godot|services)\b/m,file)
        }
    }
})

test('shared hierarchy and blank game have no example button or command dependencies',()=>{
    const rootScene=read(sdkPrefix+'framework/game/ui/assets/mount/ui_root.tscn')
    const nodes=[...rootScene.matchAll(/\[node name="([^"]+)" type="(\w+)"(?: parent="([^"]+)")?\]/g)]
    assert.equal(nodes.length,19)
    assert.equal(nodes[0][1],'UIRoot')
    assert.equal(nodes[0][2],'CanvasLayer')
    assert(nodes.slice(1).every(row=>row[2]==='Control'))
    const children=path=>nodes.filter(row=>row[3]===path).map(row=>row[1])
    assert.deepEqual(children('.'),['UIMain','UIPanel','UIPopup','UIModal','UIFeedback','UIExclusive'])
    const reference=sdkPrefix+'docs/plans/ui_mount_reference.json'
    if(exists(reference)) {
        const {project,layers}=json(reference)
        assert.equal(project.uiRoot,nodes[0][1])
        assert.deepEqual(layers.map(layer=>layer.id),children('.'))
        assert.deepEqual(layers.map(layer=>layer.rank),[0,1,2,3,4,5])
    }
    assert.deepEqual(children('UIMain'),['Full','Projected','SafeArea'])
    assert.deepEqual(children('UIMain/SafeArea'),['TopLeft','Top','TopRight','Left','Center','Right','BottomLeft','Bottom','BottomRight'])
    assert(exists(sdkPrefix+'framework/host/session.lin'))
    independentGame(process.env.LIN_BLANK_PROJECT)
    for (const [name,file] of files(sdkPrefix+'framework',p=>p.split('/').includes('.lin')||p==='platforms')) {
        if(!/\.(lin|tscn|tres|json)$/.test(name)) continue
        assert.doesNotMatch(read(file),/examples[\\/]tower|TOWER_|HudAction|ASSIST\s*=\s*2050|%QuickPick|%Go"|%Wind"|开波|造塔|苔光防线/i,file)
    }
})

test('Tower Lin and Godot scene labels have glyphs without a system font',{skip:!exists('examples/tower')},async()=>{
    function towerText() {
        let text = '−×＋。！？【】「」·，…　'
        for (let i=32;i<127;i++) text+=String.fromCharCode(i)
        for (const dir of ['game','hot','godot/features','godot/common']) {
            for (const [name,file] of files('examples/tower/'+dir,p=>p.split('/').includes('.lin'))) {
                if (!name.endsWith('.lin') && !name.endsWith('.tscn')) continue
                for (const match of read(file).matchAll(/"((?:[^"\\\n]|\\.)*)"/gu)) text+=match[1]
            }
        }
        for (const [name,file] of files('examples/tower/resources/localization')) {
            if (name.endsWith('.json')) text += Object.values(JSON.parse(read(file))).join('')
        }
        return [...new Set(text)].sort().join('')
    }
    const font=fs.readFileSync('examples/tower/godot/common/fonts/meadow.ttf')
    const u16=p=>font.readUInt16BE(p), u32=p=>font.readUInt32BE(p)
    let cmap
    for (let i=0;i<u16(4);i++) {
        const p=12+16*i
        if (font.toString('ascii',p,p+4)==='cmap') cmap=u32(p+8)
    }
    assert(cmap)
    // The bundled Meadow subset uses Unicode BMP format 4 (OpenType cmap).
    let table
    for (let i=0;i<u16(cmap+2);i++) {
        const p=cmap+4+8*i, sub=cmap+u32(p+4)
        if ((u16(p)===0 || u16(p)===3) && u16(sub)===4) table=sub
    }
    assert(table)
    const span=u16(table+6)
    function glyph(code) {
        for (let p=table+14;p<table+14+span;p+=2) {
            if (code>u16(p)) continue
            const start=u16(p+span+2)
            if (code<start) return 0
            const delta=u16(p+2*span+2), off=p+3*span+2
            const gid=u16(off) ? u16(off+u16(off)+2*(code-start)) : code
            return gid && ((gid+delta)&0xffff)
        }
        return 0
    }
    const text=towerText()
    for (const c of '触控音频写入读档恢复✓–玩法说明') assert(text.includes(c),c)
    const missing=[...text].filter(c=>!glyph(c.codePointAt(0)))
    assert.equal(missing.join(''),'','Run just font. Missing '+missing.join(''))
})

function preview(t,setting={name:'default'}) {
    const dir = sandbox(t), fixed = dir+'/packages/fixed', base = dir+'/dist', dest = base+'/demo_wechat_wasm32'
    const legacy = dir+'/devtools/wechat'
    function update(body,extra=false) {
        for (const f of ['project.config.json','project.private.config.json']) save(fixed+'/'+f,setting)
        write(fixed+'/lin.wasm',body)
        write(fixed+'/js/libs/godot.js','engine '+body)
        write(fixed+'/game.js','entry '+body)
        if (extra) write(fixed+'/new.js','new file')
        const files = fingerprints(fixed)
        save(dir+'/wechat_report.json',{plugin:pluginVersion,files})
        save(dir+'/identity.json',{game:'demo',build:files['lin.wasm']})
    }
    update('version1')
    function refresh(commit,fresh=false) {
        const env={...process.env,LIN_TEST_WECHAT:path.relative(root,dir).replaceAll('\\','/'),LIN_TEST_FRESH:fresh?'1':'0',LIN_TEST_FAILURE:commit?'1':'0'}
        const r=spawnSync(env.LIN,['test',sdkPrefix+'tools/workspace','-f','TestWechatFixture','--no-cache'],{env,encoding:'utf8',windowsHide:true})
        if(r.error) throw r.error
        if(r.status) throw Error(r.stdout+r.stderr)
        return dest
    }
    return {update,dest,fixed,legacy,refresh}
}

test('dist imports settings from the previous IDE folder only once',t=>{
    const {update,dest,legacy,refresh} = preview(t)
    save(legacy+'/.state/demo.json',{game:'demo'})
    write(legacy+'/demo/project.config.json','old AppID')
    write(legacy+'/demo/project.private.config.json','local settings')
    write(legacy+'/demo/game.js','local edits')
    assert.equal(refresh().replaceAll('\\','/'),dest)
    assert.equal(read(dest+'/project.config.json'),'old AppID')
    assert.equal(read(dest+'/project.private.config.json'),'local settings')
    assert.equal(read(dest+'/game.js'),'entry version1')
    write(dest+'/project.config.json','new AppID')
    update('version2')
    refresh()
    assert.equal(read(dest+'/project.config.json'),'new AppID')
    assert.equal(read(legacy+'/demo/project.config.json'),'old AppID')
})

test('explicit fresh WeChat import resets only managed settings and rolls back on failure',t=>{
    const {dest,fixed,legacy,refresh} = preview(t,{compileType:'game',appid:'build_placeholder'})
    save(legacy+'/.state/demo.json',{game:'demo'})
    save(legacy+'/demo/project.config.json',{appid:'legacy'})
    refresh(undefined,true)
    const shared=dest+'/project.config.json', local=dest+'/project.private.config.json'
    assert.equal(JSON.parse(read(shared)).appid,'touristappid')
    assert.equal(JSON.parse(read(fixed+'/project.config.json')).appid,'build_placeholder')
    assert.deepEqual(JSON.parse(read(local)),{})
    save(shared,{appid:'chosen'})
    save(local,{projectname:'personal'})
    const before=fingerprints(dest)
    refresh()
    assert.deepEqual(fingerprints(dest),before)
    assert.throws(()=>refresh(()=>{throw Error('commit failed')},true),/commit failed/)
    assert.deepEqual(fingerprints(dest),before)
    refresh(undefined,true)
    assert.equal(JSON.parse(read(shared)).appid,'touristappid')
    assert.deepEqual(JSON.parse(read(local)),{})
    assert.equal(read(dest+'/lin.wasm'),'version1')
    write(dest+'/game.js','manual')
    assert.throws(()=>refresh(undefined,true),/Local files changed/)
    assert.equal(read(dest+'/game.js'),'manual')
})

test('IDE settings survive sync, generated edits require intervention',t=>{
    const {update,dest,refresh} = preview(t)
    refresh()
    assert.equal(read(dest+'/project.config.json'),JSON.stringify({name:'default'},null,2)+'\n')
    write(dest+'/project.config.json','local')
    const project = fs.statSync(dest,{bigint:true}).ino
    const config = fs.statSync(dest+'/project.config.json',{bigint:true}).ino
    update('version2')
    refresh()
    assert.equal(fs.statSync(dest,{bigint:true}).ino,project)
    assert.equal(fs.statSync(dest+'/project.config.json',{bigint:true}).ino,config)
    assert.equal(read(dest+'/project.config.json'),'local')
    assert.equal(read(dest+'/lin.wasm'),'version2')
    assert.equal(read(dest+'/js/libs/godot.js'),'engine version2')
    write(dest+'/lin.wasm','user edit')
    assert.throws(()=>refresh(),/Local files changed/)
    assert.equal(read(dest+'/lin.wasm'),'user edit')
})

test('unmanaged or modified input is never replaced',t=>{
    const {dest,refresh,fixed} = preview(t)
    write(dest+'/notes','local')
    assert.throws(()=>refresh(),/Unmanaged/)
    write(fixed+'/lin.wasm','tampered')
    assert.throws(()=>refresh(),/export changed/)
    assert.equal(read(dest+'/notes'),'local')
})

for (const extra of [false,true]) test('failed state update rolls back '+(extra?'directory replacement':'in-place changes'),t=>{
    const {update,dest,refresh} = preview(t)
    refresh()
    const before = fingerprints(dest)
    update('version2',extra)
    assert.throws(()=>refresh(()=>{throw Error('commit failed')}),/commit failed/)
    assert.deepEqual(fingerprints(dest),before)
    refresh()
    assert(exists(dest+'/lin.wasm'))
    assert.equal(read(dest+'/lin.wasm'),'version2')
})
