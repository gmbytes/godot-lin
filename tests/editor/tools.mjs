import {collectMethods,receiver} from '../../tools/editor/godot_completion.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {root,temporary,write,read,json,save,files,sha} from '../../tools/shared/host.mjs'
import {projectFiles,validate} from '../../tools/editor/validate.mjs'
import {choose,generated,promote} from '../../tools/editor/preview.mjs'

const starter='framework/templates/starter'
test('literal validator reports original files and lines; no extra game needed',()=>{
    const entries=projectFiles(starter)
    assert.deepEqual(validate(entries),[])
    entries.set('fixed/gameplay/bad.lin','// skipped\nservices.Text("bad_key","")\nservices.Language("bad_locale")\ngodot.Load("res://MAIN.tscn")')
    const cfg=JSON.parse(entries.get('game.json'))
    cfg.asset_dependencies['textures/star']=['config/plain','textures/unknown']
    entries.set('game.json',JSON.stringify(cfg))
    const result=validate(entries)
    assert.deepEqual(result.filter(v=>v.file.endsWith('bad.lin')).map(v=>v.line),[2,2,3,4])
    assert(result.some(v=>v.text.includes('Cyclic asset')))
    assert(result.some(v=>v.text.includes('textures/unknown')))
})
test('linked tables are validated regardless of declaration order',()=>{
    const entries=projectFiles(starter)
    const file='resources/config/levels.json'
    const tryBad=(mutate,pattern)=>{
        const doc=JSON.parse(read(starter+'/'+file))
        mutate(doc)
        entries.set(file,JSON.stringify(doc))
        const errors=validate(entries)
        assert.equal(errors.length,1)
        assert.equal(errors[0].file,file)
        assert.match(errors[0].text,pattern)
    }
    tryBad(d=>d.tables.levels.rows[1].id='first',/Duplicate primary key/)
    tryBad(d=>d.tables.levels.rows[1].chapter=2,/Missing foreign key/)
    tryBad(d=>d.tables.levels.references.chapter='absent',/Unknown reference/)
    tryBad(d=>d.tables.chapters.rows[0].id=1.2,/Invalid primary key/)
    tryBad(d=>d.table_version=0,/Invalid table_version/)
    entries.set(file,'{\n"oops":\n}')
    assert.match(validate(entries)[0].text,/Invalid JSON/)
})
test('workspace rejects reverse imports, name collisions, broken and cyclic page dependencies',t=>{
    const tmp=temporary('bin/cache','check_')
    t.after(()=>tmp.close())
    const put=(file,body)=>write(tmp.dir+'/'+file,body)
    for(const dir of ['framework/fixed',starter]) for(const [name,file] of files(dir,generated))
        put(dir+'/'+name,fs.readFileSync(file))
    for(const file of ['tools/shared/host.mjs','tools/shared/tables.mjs','tools/editor/validate.mjs','tools/editor/preview.mjs','plugins/third-party/dependencies.json'])
        put(file,read(file))
    const tool=root+'/bin/tools/workspace.exe'
    const run=pattern=>{
        const child=spawnSync(tool,['validate'],{cwd:tmp.dir,encoding:'utf8',windowsHide:true,
            env:{...process.env,LIN_ARGS:'--starter',LIN_ROOT:tmp.dir}})
        const log=child.stdout+child.stderr
        assert.equal(child.status,pattern?1:0,log)
        if (pattern) assert.match(log,pattern)
    }
    run()
    const main=starter+'/fixed/game_bootstrap/main.lin'
    put(main,'// location probe\nservices.Text("missing_key","")\n')
    run(/game_bootstrap\/main\.lin:2: error: Missing key missing_key/)
    put(main,read(main))
    const spec='framework/fixed/features.json'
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
    const shell='framework/fixed/ui/mount/ui_root.tscn'
    put(shell,read(shell)+'\n[ext_resource type="PackedScene" path="res://ui/hud.tscn" id="app"]\n')
    run(/Shared resource depends on game/)
    put(shell,read(shell))
    const source='framework/fixed/ui/pages/pages.lin'
    put(source,read(source)+'\nimport\tsrc.gameplay.aim\n')
    run(/Service depends on game/)
    put(source,read(source))
    const base=starter+'/fixed/'
    for (const pkg of ['godot','services','std.fs','std.time','std.net','std.ffi','src.ui']) {
        put(base+'gameplay/invalid.lin','import '+pkg+'\n')
        run(/Gameplay depends on host/)
    }
    put(base+'gameplay/invalid.lin','@Extern("clock")\n')
    run(/Native call in gameplay/)
    put(base+'gameplay/invalid.lin','')
    put(base+'game_state/main.lin','')
    run(/Module conflict/)
})
test('preview selects changed configuration, keeps authored input immutable and refuses a fixed change',()=>{
    const active={fixed:'a',hot:'b',config:new Map([['config/start.json','1']]),profiles:[{version:0,data:'start'},{version:1,data:'next'}]}
    const modified={...active,config:new Map([['config/start.json','2']])}
    assert.deepEqual(choose(modified,active),{version:0,dataOnly:true})
    assert.deepEqual(choose({...modified,hot:'c'},active),{version:1,dataOnly:false})
    assert.throws(()=>choose({...active,fixed:'c'},active),/Press r/)
    assert.throws(()=>choose(modified,active,42),/Missing profile/)
    assert(generated('godot/framework/ui/pages/dialog.tscn'))
    assert(!generated('godot/ui/themes/default.tres'))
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
