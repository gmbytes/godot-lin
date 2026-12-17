import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {readZip,writeZip} from '../tools/shared/archive.mjs'
import {sources,ignored,safeBytes} from '../tools/bundle/main.mjs'
import {save,write,read,inside,temporary,exists} from '../tools/shared/host.mjs'
import {sync,fingerprints,pluginVersion} from '../tools/exporters/wechat/preview.mjs'

function sandbox(t) {
    const work = temporary('bin/cache','case_')
    t.after(()=>work.close())
    return work.dir
}

test('source package excludes credentials, generated files and SDKs',()=>{
    const entries = new Map(sources())
    const binding = 'plugins/godot-lin-binding/'
    for (const file of ['lin.toml','src/scene.lin','src/abi.lin','src/interface.lin','src/native.lin','src/nodes.lin','src/web.lin','src/values.lin','src/tables.lin','src/codes.lin','src/hosted.lin','src/objects.lin','src/resources.lin','src/signals.lin','src/schema.json','tests/nogc.mjs','tests/compat.mjs','web/bridge.js','web/scene.gd','tests/project/cube.tres','tools/bindgen/main.lin','tests/probe/src/common.lin','tests/web.mjs'])
        assert(entries.has(binding+file),file)
    for (const name of entries.keys()) assert(!name.startsWith(binding+'bin/') && !name.startsWith(binding+'.git/'),name)
    for (const name of ['justfile','tools/workspace/lin.toml','tools/workspace/src/main.lin','tools/shared/host.mjs','tools/bundle/main.mjs','framework/fixed/lin.toml','plugins/third-party/dependencies.json']) assert(entries.has(name),name)
    for (const name of entries.keys()) assert(!/^(keys|bin)\/|\/\.git\/|\.pem$|\.keystore$/i.test(name),name)
    assert(!ignored('plugins/third-party/math/src/vector.lin'))
    assert(ignored('plugins/third-party/downloads/unused.zip'))
    assert(ignored('plugins/third-party/toolchains/bin/tool.exe'))
    assert(ignored('games/new_game/godot/framework/game_bootstrap/runtime.gd'))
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

function preview(t) {
    const dir = sandbox(t), fixed = dir+'/packages/fixed', base = dir+'/dist', dest = base+'/demo_wechat_wasm32'
    const legacy = dir+'/devtools/wechat'
    function update(body,extra=false) {
        for (const f of ['project.config.json','project.private.config.json']) save(fixed+'/'+f,{name:'default'})
        write(fixed+'/lin.wasm',body)
        write(fixed+'/js/libs/godot.js','engine '+body)
        write(fixed+'/game.js','entry '+body)
        if (extra) write(fixed+'/new.js','new file')
        const files = fingerprints(fixed)
        save(dir+'/wechat_report.json',{plugin:pluginVersion,files})
        save(dir+'/identity.json',{game:'demo',build:files['lin.wasm']})
    }
    update('version1')
    return {update,dest,fixed,legacy,refresh:commit=>sync('demo',dir,base,()=>{},commit,legacy)}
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
