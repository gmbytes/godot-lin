import {collectMethods,receiver} from '../../tools/editor/godot_completion.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {root,temporary,write,read,json,save,files,sha} from '../../tools/shared/host.mjs'
import {projectFiles,validate} from '../../tools/editor/validate.mjs'
import {inputs,choose,generated,promote,ignorePreviewInput} from '../../tools/editor/preview.mjs'

const blank=process.env.LIN_BLANK_PROJECT
assert(blank,'Run the test suite with just unit')
test('literal validator reports original files and lines; no extra game needed',()=>{
    const entries=projectFiles(blank)
    assert.deepEqual(validate(entries),[])
    entries.set('game/features/demo/model_bad.lin','// skipped\nservices.Text("bad_key","")\nservices.Language("bad_locale")\ngodot.Load("res://MAIN.tscn")')
    const cfg=JSON.parse(entries.get('game.json'))
    entries.set('resources/localization/en.json','{}')
    entries.set('resources/localization/zh_cn.json','{}')
    cfg.asset_dependencies={'config/plain':['config/plain','textures/unknown']}
    entries.set('game.json',JSON.stringify(cfg))
    const result=validate(entries)
    assert.deepEqual(result.filter(v=>v.file.endsWith('bad.lin')).map(v=>v.line),[2,2,3,4])
    assert(result.some(v=>v.text.includes('Cyclic asset')))
    assert(result.some(v=>v.text.includes('textures/unknown')))
})
test('profile resources must be valid JSON objects',()=>{
    const entries=projectFiles(blank)
    const file='resources/config/plain.json'
    for (const invalid of ['null','false','[]','12']) {
        entries.set(file,invalid)
        const issues=validate(entries)
        assert.equal(issues.length,1)
        assert.equal(issues[0].file,file)
        assert.match(issues[0].text,/JSON configuration object/)
    }
    entries.set(file,'{"oops":}')
    assert.match(validate(entries)[0].text,/Invalid JSON/)
})
test('preview tracks shared runtime, host and empty tables but ignores platform export files',()=>{
    for(const path of ['features.json','lin.toml','game/ui/assets/mount/ui_root.tscn','game/resources/updates/updates.lin','game/rules/lin.toml','bindings/ptrcall_native.lin','host/session.lin','host/controls.lin','host/empty_cfg/src/tables.lin'])
        assert.equal(ignorePreviewInput('framework',path),false,path)
    for(const path of ['platforms/web/index.html','game/ui/.lin/cache'])
        assert.equal(ignorePreviewInput('framework',path),true,path)
})
test('workspace rejects reverse imports, name collisions, broken and cyclic page dependencies',t=>{
    const tmp=temporary('bin/cache','check_')
    t.after(()=>tmp.close())
    const put=(file,body)=>write(tmp.dir+'/'+file,body)
    for(const [name,file] of files('framework',name=>generated(name)||name==='platforms'))
        put('framework/'+name,fs.readFileSync(file))
    for(const file of ['tools/shared/host.mjs','tools/editor/validate.mjs','tools/editor/preview.mjs','plugins/third-party/dependencies.json'])
        put(file,read(file))
    for (const [name,file] of files(blank)) put('games/blank/'+name,fs.readFileSync(file))
    put('games/blank/resources/localization/en.json','{}')
    const tool=root+'/bin/tools/workspace.exe'
    const run=(pattern,cmd='validate')=>{
        const child=spawnSync(tool,[cmd],{cwd:tmp.dir,encoding:'utf8',windowsHide:true,
            env:{...process.env,LIN_ARGS:'blank',LIN_ROOT:tmp.dir}})
        const log=child.stdout+child.stderr
        assert.equal(child.status,pattern?1:0,log)
        if (pattern) assert.match(log,pattern)
    }
    run()
    const panel='games/blank/godot/features/shop/panel.tscn'
    const scene='[gd_scene format=3]\n[node name="Panel" type="Control"]\n'+
        '[node name="Accept" type="Button" parent="."]\nunique_name_in_owner = true\n'
    put(panel,scene)
    const ui='games/blank/game/features/shop/ui.json'
    const page={scene:'res://features/shop/panel.tscn',layer:'Modal',args:{itemId:'I64'},watch:['coins'],
        nodes:{Accept:'Button'},signals:{'%Accept.pressed':'AcceptPurchase'},focus:'%Accept'}
    const declaration=(overrides={})=>put(ui,JSON.stringify({pages:{purchase:{...page,...overrides}}}))
    declaration()
    run()
    run(null,'gen-view')
    const output=tmp.dir+'/bin/games/blank/generated/ui/'
    const api=output+'src/ui/_views.lin', glue=output+'services/_views.lin'
    const nodes=output+'src/ui_shop/_views.lin'
    const first=[read(api),read(glue),read(nodes)]
    for(const source of first) assert.match(source,/^@file:NoGC$/m)
    assert.match(first[0],/PurchasePage\(itemId: I64\)/)
    assert.doesNotMatch(first[0],/godot\.Button/)
    assert.match(first[0],/IsShopCommand\(op: I64\) -> Bool \{ op > 2100000000 && op <= 2100000001 \}/)
    assert.match(first[2],/pub accept: godot\.Button/)
    assert.match(first[1],/BindField\(id,root,0,"%Accept","Button",/)
    run(null,'gen-view')
    assert.deepEqual([read(api),read(glue),read(nodes)],first)
    put(panel,scene.replace('Accept','Renamed'))
    run(/missing unique node %Accept/,'gen-view')
    assert(!fs.existsSync(api)&&!fs.existsSync(glue)&&!fs.existsSync(nodes),'invalid scenes left stale bindings')
    put(panel,scene+scene.slice(scene.indexOf('[node name="Accept"')))
    run(/duplicate unique node/)
    put(panel,scene)
    for(const [change,error] of [
        [{nodes:{Accept:'Label'}},/expected Label, got Button/],
        [{signals:{'%Accept.down':'Go'}},/unsupported signal/],
        [{signals:{'%Accept.pressed':'Open'}},/Duplicate generated UI symbol/],
        [{events:'IsShopCommand'},/Duplicate generated UI symbol/],
        [{args:{itemId:'String'}},/one I64/],
        [{args:{let:'I64'}},/one I64/],
        [{watch:'coins'},/expected array/],
        [{watch:['coins','coins']},/invalid UI subscription/],
        [{events:true},/expected non-empty string/],
        [{content:'%Accept'},/invalid content/],
        [{cache:null},/expected bool/],
        [{modal:false},/inconsistent modal/],
        [{scene:'res://../panel.tscn'},/scene must belong/],
        [{scene:'res://features/mail/panel.tscn'},/scene must belong/],
    ]) {
        declaration(change)
        run(error,'gen-view')
    }
    put(ui,'{"pages":{"purchase":{"scene":"one","scene":"two"}}}')
    run(/duplicate key scene|Invalid JSON structure/,'gen-view')
    put(ui,'{"pages":{}} trailing')
    run(/Invalid JSON structure/,'gen-view')
    const container='[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://features/shop/panel.tscn" id="p"]\n'
    put('games/blank/godot/features/shop/outer.tscn',container+
        '[node name="Outer" type="Control"]\n[node name="Card" parent="." instance=ExtResource("p")]\n')
    declaration({scene:'res://features/shop/outer.tscn',nodes:{Buy:{type:'Button',path:'Card/%Accept'}},
        focus:'Card/%Accept',signals:{'Card/%Accept.pressed':'Buy'}})
    run(null,'gen-view')
    assert.match(read(glue),/"Card\/%Accept"/)
    put(panel,scene+'[connection signal="pressed" from="Accept" to="." method="hide"]\n')
    run(/pressed is already connected/,'gen-view')
    put(panel,scene)
    put('games/blank/godot/features/shop/outer.tscn',container+'[node name="Outer" instance=ExtResource("p")]\n')
    declaration({scene:'res://features/shop/outer.tscn'})
    run(null,'gen-view')
    assert.deepEqual(read(api),first[0])
    // Adjacent modules can use the same local control names. The navigation
    // API is shared, while each set of generated node handles is scoped.
    const mail='games/blank/game/features/mail/ui.json'
    put('games/blank/godot/features/mail/panel.tscn',scene)
    const letter={...page,scene:'res://features/mail/panel.tscn',signals:{'%Accept.pressed':'ReadLetter'}}
    put(mail,JSON.stringify({pages:{letter}}))
    run(null,'gen-view')
    assert.match(read(api),/LetterPage\(/)
    assert.match(read(api),/PurchasePage\(/)
    assert.match(read(api),/IsMailCommand\(op: I64\) -> Bool \{ op > 2100000000 && op <= 2100000001 \}/)
    assert.match(read(api),/IsShopCommand\(op: I64\) -> Bool \{ op > 2100000001 && op <= 2100000002 \}/)
    assert.equal(read(api).match(/pub const WATCH_COINS:/g).length,1)
    assert.doesNotMatch(read(nodes),/LetterNodes/)
    const other=output+'src/ui_mail/_views.lin'
    assert.match(read(other),/^@file:NoGC$/m)
    assert.match(read(other),/LetterNodes/)
    assert.doesNotMatch(read(other),/PurchaseNodes/)
    put(mail,JSON.stringify({pages:{purchase:letter}}))
    run(/duplicate or invalid UI page/,'gen-view')
    put(mail,JSON.stringify({pages:{letter:{...letter,signals:page.signals}}}))
    run(/Duplicate generated UI symbol/,'gen-view')
    declaration({mount:'UIModal/Existing'})
    put(mail,JSON.stringify({pages:{letter:{...letter,mount:'UIModal/Existing'}}}))
    run(/duplicate mount/,'gen-view')
    put(mail,'{"pages":{}}')
    put(ui,'{"pages":{}}')
    run(null,'gen-view')
    assert(!fs.existsSync(nodes)&&!fs.existsSync(other))
    // Feed the actual guide's JSON into the editor generator to catch stale API examples.
    const guide=read(tmp.dir+'/games/blank/framework_rules.md')
    const example=guide.match(/```json\r?\n([\s\S]*?)\r?\n```/)
    assert(example,'Missing UI declaration in the game guide')
    put('games/blank/game/features/bag/ui.json',example[1])
    put('games/blank/godot/features/bag/ui_detail.tscn','[gd_scene format=3]\n[node name="ItemDetail" type="Control"]\n'+
        '[node name="Title" type="Label" parent="."]\nunique_name_in_owner = true\n'+
        '[node name="Back" type="Button" parent="."]\nunique_name_in_owner = true\n')
    run(null,'gen-view')
    for(const symbol of ['ItemDetailPage','IsBagCommand','DetailLifecycle','WATCH_INVENTORY']) assert(read(api).includes(symbol),symbol)
    const bag=read(output+'src/ui_bag/_views.lin')
    assert.match(bag,/ItemDetailView\(\)/)
    assert.match(bag,/pub title: godot\.Label/)
    put('games/blank/ui.json','{"pages":{}}')
    run(/Move page declarations/)
    fs.unlinkSync(tmp.dir+'/games/blank/ui.json')
    const descriptor='games/blank/game.json'
    put(descriptor,JSON.stringify({...json(blank+'/game.json'),require_tables:'true'}))
    run(/require_tables must be a boolean/)
    put(descriptor,JSON.stringify({...json(blank+'/game.json'),require_tables:true}))
    run(/Missing .*catalog\.json.*just export/)
    put(descriptor,read(blank+'/game.json'))
    const main='games/blank/game/bootstrap/main.lin'
    put(main,'// location probe\nservices.Text("missing_key","")\n')
    run(/bootstrap\/main\.lin:2: error: Missing key missing_key/)
    put(main,read(blank+'/game/bootstrap/main.lin'))
    const spec='framework/features.json'
    const original=json(spec)
    put(spec,JSON.stringify({...original,events:{version:1,requires:['settings']}}))
    run(/cyclic framework feature/)
    put(spec,JSON.stringify({...original,settings:{version:1,scene:'ui/pages/not_found.tscn'}}))
    run(/Missing or mismatched resource/)
    put(spec,JSON.stringify({...original,confirm:{...original.confirm,events:['effects_changed']}}))
    run(/duplicate shared event/)
    put(spec,JSON.stringify({...original,confirm:{...original.confirm,requires:['navigation','navigation']}}))
    run(/Repeated feature dependency/)
    put(spec,JSON.stringify({...original,retry:{...original.retry,scene:original.confirm.scene}}))
    run(/duplicate shared page/)
    const mount=original.ui_mount
    put(spec,JSON.stringify({...original,ui_mount:{...mount,assets:[...mount.assets,...mount.assets]}}))
    run(/Duplicate feature asset/)
    put(spec,JSON.stringify({...original,ui_mount:{...mount,assets:['ui/mount/absent.tscn']}}))
    run(/Missing or mismatched resource/)
    put(spec,JSON.stringify({...original,ui_mount:{...mount,assets:[]}}))
    run(/Undeclared shared scene/)
    put(spec,JSON.stringify(original))
    const shell='framework/game/ui/assets/mount/ui_root.tscn'
    put(shell,read(shell)+'\n[ext_resource type="PackedScene" path="res://features/shop/hud.tscn" id="app"]\n')
    run(/Shared resource depends on game/)
    put(shell,read(shell))
    const source='framework/game/ui/internal/pages.lin'
    put(source,read(source)+'\nimport\tsrc.gameplay.aim\n')
    run(/Service depends on game/)
    put(source,read(source))
    const base='games/blank/game/'
    for (const pkg of ['godot','services','std.fs','std.time','std.net','std.ffi','src.ui']) {
        put(base+'features/shop/model.lin','import '+pkg+'\n')
        run(/Gameplay depends on host/)
    }
    put(base+'features/shop/model.lin','@Extern("clock")\n')
    run(/Native call in gameplay/)
    put(base+'features/shop/model.lin','')
    put(base+'features/shop/util.lin','')
    run(/Unknown feature file/)
    fs.unlinkSync(tmp.dir+'/'+base+'features/shop/util.lin')
    put(base+'features/shop/ui_buy.lin','import src.ui_mail\n')
    run(/another feature's presentation/)
    put(base+'features/shop/ui_buy.lin','import src.gameplay.shop\n')
    put(base+'features/shop/controller.lin','import src.ui_shop\n')
    put(base+'features/mail/controller.lin','import src.ui_mail\n')
    run()
    const config='games/blank/bin/config/'
    put(config+'src/items.lin','')
    run(/Missing .*catalog\.json.*just export/)
    put(config+'data/catalog.json','{}')
    run(/Invalid config catalog/)
    put(config+'data/catalog.json','{"release":"'+'a'.repeat(64)+'","target":"client","format_version":1,"tables":{}}')
    run(/Config release mismatch/)
    put(base+'state/main.lin','')
    run(/Module conflict/)
})
test('preview discovers the first export, keeps the active profile for table edits and detects schema changes',t=>{
    const tmp=temporary('bin/cache','tables_')
    t.after(()=>tmp.close())
    const game=tmp.dir+'/game'
    const settings={...json(blank+'/game.json'),profiles:[{version:0,data:'plain'},{version:1,data:'next'}]}
    save(game+'/game.json',settings)
    const empty=inputs(game)
    assert.equal(empty.tableRelease,undefined)
    save(game+'/game/features/info/ui.json',{pages:{}})
    assert.throws(()=>choose(inputs(game),empty),/Press r/)
    fs.unlinkSync(game+'/game/features/info/ui.json')
    const base=game+'/bin/config/'
    write(base+'lin.toml','[package]')
    assert.throws(()=>inputs(game),/Missing .*catalog\.json.*just export/)
    for(const name of ['reader','tables','items']) write(base+'src/'+name+'.lin',name)
    const publish=value=>{
        write(base+'data/items.lcfg',value)
        save(base+'data/catalog.json',{release:sha(value),tables:{items:{}}})
        return inputs(game)
    }
    const first=publish('first')
    assert.notEqual(first.fixed,empty.fixed)
    assert.equal(first.tableRelease,sha('first'))
    const next=publish('next')
    assert.notEqual(next.data,first.data)
    assert.deepEqual(choose(next,first,undefined,0),{version:0,dataOnly:true})
    assert.deepEqual(choose(next,first,undefined,1),{version:1,dataOnly:true})
    write(base+'src/items.lin','different schema')
    assert.throws(()=>choose(inputs(game),next),/Press r/)
    assert.deepEqual(json(game+'/game.json'),settings)
})
test('preview selects changed configuration, keeps authored input immutable and refuses a fixed change',()=>{
    const active={fixed:'a',hot:'b',config:new Map([['config/start.json','1']]),profiles:[{version:0,data:'start'},{version:1,data:'next'}]}
    const modified={...active,config:new Map([['config/start.json','2']])}
    assert.deepEqual(choose(modified,active),{version:0,dataOnly:true})
    assert.deepEqual(choose({...modified,hot:'c'},active),{version:1,dataOnly:false})
    assert.throws(()=>choose({...active,fixed:'c'},active),/Press r/)
    assert.throws(()=>choose(modified,active,42),/Missing profile/)
    assert(generated('godot/addons/godot_lin/ui/pages/dialog.tscn'))
    assert(!generated('godot/common/themes/default.tres'))
})
test('stale or corrupt save cannot replace the pointer visible to a running game',t=>{
    const tmp=temporary('bin/cache','save_')
    t.after(()=>tmp.close())
    const out=tmp.dir, dest=tmp.dir+'/active', release=sha('manifest')
    const file=out+'/feed/updates/'+release+'/manifest.json'
    write(file,'manifest')
    save(out+'/feed/current.json',{release,version:1,issued:10})
    write(dest+'/current.json','original')
    assert.equal(promote(out,dest,()=>false),null)
    assert.equal(read(dest+'/current.json'),'original')
    write(file,'bad manifest')
    assert.throws(()=>promote(out,dest,()=>true))
    assert.equal(read(dest+'/current.json'),'original')
})

test('generated Godot completion is restricted to exact imported API names',()=>{
    const resolve=(line,header='import godot')=>receiver(header+'\n'+line,{line:header.split('\n').length,character:line.length})
    assert.deepEqual(resolve('    let img=godot.ImageApi.Sa'),{name:'ImageApi',prefix:'Sa'})
    for (const line of ['// godot.ImageApi.',' " godot.ImageApi.',' other.godot.ImageApi.',' a.ImageApi.', ' godot.Value.',' godot.'])
        assert(!resolve(line),line)
    assert(!resolve('godot.ImageApi.','import other'))
    assert(!resolve('godot.ImageApi.','import godot\nlet godot = other'))
    const source='//! Generated by godot_bindgen from Godot 4.8 Standard.\n@file:NoGC\ndef ImageApi {\n    pub fun New() -> V { NewObject("Image") }\n}'
    assert.deepEqual(collectMethods(source).get('ImageApi'),[{label:'New',kind:2,detail:'pub fun New() -> V'}])
    assert.equal(collectMethods(source.replace('Generated','Private')).size,0)
    assert.equal(collectMethods(source.replace('New()','[invalid]')).size,0)
    assert.equal(collectMethods(source.slice(0,-1)).size,0)
})
