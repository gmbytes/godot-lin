// Verify the output of the native Lin exporter and run the optional browser test.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {brotliDecompressSync} from 'node:zlib'
import {json,save,write,read,exists,run,digest,inside,root} from '../../shared/host.mjs'
import {readZip} from '../../shared/archive.mjs'
import {fingerprints,verified,verifyGlue,sync,pluginVersion} from './preview.mjs'

const [action,id,folder,src] = process.argv.slice(2)
const fixed = folder+'/packages/fixed'
function loader(target) {
    assert.equal(json(folder+'/identity.json').build,digest(target+'/lin.wasm'))
    const scenario = src+'/tests/wasm.json'
    const log = run(process.execPath,['tests/platforms/wechat_loader.js',path.resolve(target),...(exists(scenario)?[scenario]:[])])
    write(folder+'/loader.log',log)
    console.log(log.trim())
}
function check(dest) {
    const assets = readZip(dest+'/engine/godot.zip')
    loader(dest)
    assert.equal(read(dest+'/game.js').split('startLinGame').length,2)
    for (const name of ['project.config.json','game.json']) assert(exists(dest+'/'+name))
    verifyGlue(dest)
    assert.equal(digest(dest+'/engine/godot.wasm.br'),digest(folder+'/mini_input/godot.wasm.br'))
    assert(assets.has('addons/godot_lin/identity.json'))
    for (const name of assets.keys()) assert(!/godot_mini_game\/|\.(lbc|dll|so|pem|wasm|br)$/.test(name), name)
    const bytes = {}, files = fingerprints(dest)
    for (const file of Object.keys(files)) {
        const key = /^(engine|subpacks)\//.exec(file)?.[1] || 'main'
        bytes[key] = (bytes[key] || 0) + fs.statSync(dest+'/'+file).size
    }
    save(folder+'/wechat_report.json',{plugin:pluginVersion,bytes,files,device_tested:false})
    console.log(dest,bytes)
}
async function test() {
    verified(id,folder)
    const log = run(process.execPath,['--experimental-vm-modules','tests/platforms/wechat_entry.js',path.resolve(fixed)])
    write(folder+'/entry.log',log)
    const dir = folder+'/client_probe'
    fs.mkdirSync(dir,{recursive:true})
    for (const name of ['lin.wasm','lin_boot.js','lin_host.js','engine/godot.zip','js/libs/godot.js'])
        fs.copyFileSync(fixed+'/'+name,dir+'/'+path.basename(name))
    write(dir+'/godot.wasm',brotliDecompressSync(fs.readFileSync(fixed+'/engine/godot.wasm.br')))
    const page = read(folder+'/page.html').replace('<script src="godot.js">','<script>window.GameGlobal=window;</script><script src="lin_boot.js"></script><script src="godot.js">')
        .replaceAll('game.pck','godot.zip').replace('canvasResizePolicy:0,','canvasResizePolicy:0,persistentPaths:[],')
        .replace(/const decoder =[\s\S]+?(?=await Promise\.all\()/,`const loadLin = () => startLinGame({
            async instantiate(path,imports) { return WebAssembly.instantiate(await (await fetch(path)).arrayBuffer(),imports) }
        },GameGlobal,test);\n`)
    write(dir+'/index.html',page)
    const {browser} = await import('../../../tests/platforms/web.mjs')
    await browser(id,src,folder,dir,false)
}
inside(root+'/bin/games',folder)
switch (action) {
    case 'export': check(fixed); break
    case 'test': await test(); break
    case 'preview': console.log('微信开发者工具 → 小游戏 → 导入',sync(id,folder)); break
    case 'probe': loader(folder+'/probe'); break
    default: throw Error(action)
}
