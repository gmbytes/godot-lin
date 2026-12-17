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
    const {browser,captureChrome} = await import('../../../tests/platforms/web.mjs')
    await browser(id,src,folder,dir,false)
    // 再用小游戏原始入口测试分包、输入法初始化和触控。普通 Web 页绕过了适配器。
    for (const name of ['game.js','adapter.js','js/libs/godot.js'])
        write(dir+'/'+name,fs.readFileSync(fixed+'/'+name))
    const touch = src+'/tests/touch.json'
    const recipe = exists(touch) ? json(touch) : {steps:[],expect:[]}
    save(dir+'/touch.json',recipe.steps)
    fs.copyFileSync('tests/platforms/wechat_game.js',dir+'/wechat_game.js')
    const messages = await captureChrome(folder,dir,{
        transform:html=>html.split('<script')[0]+'<script type="module" src="wechat_game.js"></script></body></html>',
        finished:/WX_GAME_DONE|MINI_START_FAILED/
    })
    const result = messages.join('\n')
    write(folder+'/wechat_game.log',result+'\n')
    assert(!/WEB_FAILURE|ERROR:|MINI_START_FAILED|success=false/.test(result),result)
    for (const token of ['LIN_GAME_READY game='+id+' ', 'LIN_GAME_DRAWN game='+id+' ', ...recipe.expect,'WX_GAME_DONE'])
        assert(result.includes(token),'Missing '+token+'\n'+result)
    console.log('PASS game.js, WebGL first frame and',recipe.expect.length,'touch checks (Chrome simulation)')
}
inside(root+'/bin/games',folder)
switch (action) {
    case 'export': check(fixed); break
    case 'test': await test(); break
    case 'preview': {
        const project = sync(id,folder)
        verifyGlue(project)
        console.log('微信开发者工具 → 小游戏 → 导入',project)
        break
    }
    case 'probe': loader(folder+'/probe'); break
    default: throw Error(action)
}
