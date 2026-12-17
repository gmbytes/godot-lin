import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {readZip,writeZip} from '../tools/shared/archive.mjs'
import {sources,ignored,safeBytes} from '../tools/bundle/main.mjs'
import {save,write,read,inside,temporary,exists,spec} from '../tools/shared/host.mjs'
import {sync,fingerprints,pluginVersion} from '../tools/exporters/wechat/preview.mjs'

function sandbox(t) {
    const work = temporary('bin/cache','case_')
    t.after(()=>work.close())
    return work.dir
}

test('source package excludes credentials, generated files and SDKs',()=>{
    const entries = new Map(sources())
    const binding = 'plugins/godot-lin-binding/'
    for (const file of ['lin.toml','src/scene.lin','src/abi.lin','src/interface.lin','src/native.lin','src/nodes.lin','src/web.lin','src/values.lin','src/tables.lin','src/codes.lin','src/hosted.lin','src/objects.lin','src/resources.lin','src/signals.lin','src/schema.json','tests/nogc.mjs','tests/compat.mjs','web/bridge.js','tests/project/cube.tres','tools/bindgen/main.lin','tests/probe/src/common.lin','tests/web.mjs'])
        assert(entries.has(binding+file),file)
    for (const name of entries.keys()) assert(!name.startsWith(binding+'bin/') && !name.startsWith(binding+'.git/'),name)
    for (const name of ['justfile','tools/workspace/lin.toml','tools/workspace/src/main.lin','tools/shared/host.mjs','tools/bundle/main.mjs','framework/fixed/lin.toml','plugins/third-party/dependencies.json']) assert(entries.has(name),name)
    for (const name of entries.keys()) assert(!/^(keys|bin|games)\/|\/\.git\/|\.pem$|\.keystore$/i.test(name),name)
    for (const name of entries.keys()) assert(!/\.(?:gd|gdc|gde)(?:\.uid)?$/i.test(name),name)
    for (const name of ['native','web','session','bytecode','preset']) assert(entries.has('framework/templates/game_host/'+name+'.lin'))
    assert([...entries.keys()].every(name=>!name.startsWith('runtime/')))
    const version=spec.lin.version.replaceAll('.','_')
    assert(entries.has('framework/platforms/native/lin_'+version+'_elf.patch'))
    assert(entries.has('framework/platforms/apple/lin_'+version+'_apple.patch'))
    assert(entries.has('tools/shared/elf.mjs'))
    assert(ignored('framework/platforms/native/lin_0_0_1_elf.patch'))
    assert(!ignored('plugins/third-party/math/src/vector.lin'))
    assert(ignored('plugins/third-party/downloads/unused.zip'))
    assert(ignored('plugins/third-party/toolchains/bin/tool.exe'))
    assert(ignored('games/new_game/godot/framework/game_bootstrap/lifecycle.lin'))
    assert(ignored('examples/demo/godot/addons/godot_lin/bin/game.dll'))
    assert.throws(()=>safeBytes('readme.txt','keys/renamed.txt'),/private path/)
})

test('Godot bindings are separate from game services and checked with NoGC',()=>{
    const root = 'plugins/godot-lin-binding/'
    assert.match(read(root+'lin.toml'),/^bare = true$/m)
    for (const file of fs.readdirSync(root+'src').filter(f=>f.endsWith('.lin'))) {
        const src=read(root+'src/'+file)
        assert.match(src,/^@file:NoGC$/m,file)
        assert.doesNotMatch(src,/\bGcHandle\b|\bimport (?:services|rules|std\.hot)\b/,file)
    }
    assert(!exists('framework/fixed/godot_lin/generated/scene.lin'))
})

test('private keys cannot be smuggled into a file with another extension',t=>{
    const file = sandbox(t)+'/fake.txt'
    write(file,'-----BEGIN PRIVATE KEY-----\n'+'A'.repeat(80)+'\n-----END PRIVATE KEY-----\n')
    assert.throws(()=>safeBytes('fake.txt',file),/Private key/)
    assert.throws(()=>safeBytes('secret.keystore',file))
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

test('Tower fixed and hot Lin labels have glyphs without a system font',{skip:!exists('examples/tower')},async()=>{
    const {towerText}=await import('../examples/tower/tools/font.mjs')
    const font=fs.readFileSync('examples/tower/godot/fonts/meadow.ttf')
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
    return {update,dest,fixed,legacy,refresh:(commit,fresh=false)=>sync('demo',dir,{base,verify:()=>{},commit,legacy,fresh})}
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
