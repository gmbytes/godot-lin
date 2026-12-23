// 在已导出的固定包上独立验证文件、字节数、WASM 加载和浏览器触控。
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {brotliDecompressSync} from 'node:zlib'
import {sdkPrefix,json,save,write,read,exists,run,digest,inside,root} from '../../tools/shared/host.mjs'
import {readZip} from '../../tools/shared/archive.mjs'
import {fingerprints,verified} from './wechat_check.mjs'

const [action,id,folder,src] = process.argv.slice(2)
const fixed = folder+'/packages/fixed'
function loader(target) {
    assert.equal(json(folder+'/identity.json').build,digest(target+'/lin.wasm'))
    const scenario = src+'/tests/wasm.json'
    const log = run(process.execPath,[sdkPrefix+'tests/platforms/wechat_loader.js',path.resolve(target),...(exists(scenario)?[scenario]:[])])
    write(folder+'/loader.log',log)
    console.log(log.trim())
}
function check(dest) {
    const assets = readZip(dest+'/engine/godot.zip')
    loader(dest)
    assert.equal(read(dest+'/game.js').split('startLinGame').length,2)
    for (const name of ['project.config.json','game.json']) assert(exists(dest+'/'+name))
    verified(id,folder)
    assert.equal(digest(dest+'/engine/godot.wasm.br'),digest(folder+'/mini_input/godot.wasm.br'))
    assert(assets.has('addons/godot_lin/identity.json'))
    for (const name of assets.keys()) assert(!/godot_mini_game\/|\.(gd|gdc|gde|gdextension|lbc|dll|so|pem|wasm|br)$/.test(name), name)
    const bytes = {}, files = fingerprints(dest)
    for (const file of Object.keys(files)) {
        const key = /^(engine|subpacks)\//.exec(file)?.[1] || 'main'
        bytes[key] = (bytes[key] || 0) + fs.statSync(dest+'/'+file).size
    }
    assert.deepEqual(json(folder+'/wechat_report.json').bytes,bytes)
    console.log(dest,bytes)
}
async function test(mode='test') {
    const simulate=mode==='simulate', updates=mode==='updates'
    const hashes = verified(id,folder)
    if (simulate) {
        const managed = target => Object.fromEntries(Object.entries(target).filter(([name])=>
            name!=='project.config.json' && name!=='project.private.config.json'))
        const active = fingerprints('bin/dist/'+id+'_wechat_wasm32')
        assert.deepEqual(managed(active),managed(hashes),'Run just device '+id+' -p wechat to sync the QA build')
    }
    const log = run(process.execPath,['--experimental-vm-modules',sdkPrefix+'tests/platforms/wechat_entry.js',path.resolve(fixed)])
    write(folder+'/entry.log',log)
    const dir = folder+'/client_probe'
    fs.mkdirSync(dir,{recursive:true})
    for (const name of ['lin.wasm','lin_boot.js','lin_host.js','engine/godot.zip','js/libs/godot.js'])
        fs.copyFileSync(fixed+'/'+name,dir+'/'+path.basename(name))
    write(dir+'/godot.wasm',brotliDecompressSync(fs.readFileSync(fixed+'/engine/godot.wasm.br')))
    const page = read(folder+'/page.html').replace('<script src="godot.js">','<script>window.GameGlobal=window;</script><script src="lin_boot.js"></script><script src="godot.js">')
        .replaceAll('game.pck','godot.zip').replace(/canvasResizePolicy:[02],/,'canvasResizePolicy:0,persistentPaths:[],')
        .replace(/const decoder =[\s\S]+?(?=await Promise\.all\()/,`const loadLin = () => startLinGame({
            async instantiate(path,imports) { return WebAssembly.instantiate(await (await fetch(path)).arrayBuffer(),imports) }
        },GameGlobal,test);\n`)
    write(dir+'/index.html',page)
    const {browser,captureChrome} = await import('./web.mjs')
    if (!simulate && !updates) await browser(id,src,folder,dir,false)
    const sequence = src+'/tests/wasm.json'
    if (!simulate && !updates && exists(sequence)) {
        const steps = json(sequence)
        // Exercise compiled Lin against the real Godot engine before the first physics frame.
        const source = read(sdkPrefix+'tests/platforms/wasm_contract.js')
        const log = await captureChrome(folder,dir,{
            transform: html => html.replace('await engine.start(',source.replace('/*steps*/[]',JSON.stringify(steps))+'\n        await engine.start('),
            query:'?smoke=1',finished:/WASM_CONTRACT/
        })
        write(folder+'/wasm_contract.log',log.join('\\n'))
        assert(log.includes('WASM_CONTRACT PASS '+steps.length),log.join('\\n'))
        assert(!log.some(line=>line.includes('Failed to create PositionWorklet')),log.join('\\n'))
        console.log('PASS',steps.length,'WASM scenarios against real Godot')
    }
    // 再用小游戏原始入口测试分包、输入法初始化和触控。普通 Web 页绕过了适配器。
    for (const name of ['game.js','adapter.js','js/libs/godot.js'])
        write(dir+'/'+name,fs.readFileSync(fixed+'/'+name))
    const touch = src+'/tests/touch.json'
    if (updates) fs.copyFileSync(sdkPrefix+'tests/platforms/wechat_updates.js',dir+'/wechat_updates.js')
    const recipe = updates ? {updates:(await import('./web_updates.mjs')).updateFixture(folder,dir)} : simulate ? {device:json(src+'/tests/device.json')} : exists(touch) ? json(touch) : {steps:[],expect:[]}
    if (exists(src+'/game.json') && json(src+'/game.json').display?.orientation==='auto') {
        assert.equal(json(fixed+'/game.json').deviceOrientation,'portrait')
        recipe.auto_rotate=true
    }
    if (simulate) fs.copyFileSync(sdkPrefix+'tests/platforms/wechat_device.js',dir+'/wechat_device.js')
    save(dir+'/touch.json',recipe)
    fs.copyFileSync(sdkPrefix+'tests/platforms/touch.mjs',dir+'/touch.js')
    fs.copyFileSync(sdkPrefix+'tests/platforms/wechat_game.js',dir+'/wechat_game.js')
    const frames=new Set(['left','portrait','right',...recipe.wechat_frames??[]])
    const started=performance.now()
    const messages = await captureChrome(folder,dir,{
        // 验收要完整冷启动四次，更新测试三次。多次加载使用 Web 更新测试相同的总时限。
        timeoutMs:simulate || updates ? 135000 : undefined,
        snapshot:recipe.auto_rotate && !simulate && !updates ? (name,png)=>{
            assert(frames.has(name),'Unexpected test frame '+name)
            write(folder+'/wechat_'+name+'.png',png)
        } : undefined,
        transform:html=>html.split('<script')[0]+'<script type="module" src="wechat_game.js"></script></body></html>',
        finished:updates ? /WX_UPDATES_DONE|MINI_START_FAILED/ : simulate ? /WX_QA_DONE|MINI_START_FAILED/ : /WX_GAME_DONE|MINI_START_FAILED/
    })
    const result = messages.join('\n')
    write(folder+'/wechat_game.log',result+'\n')
    assert(!/WEB_FAILURE|ERROR:|MINI_START_FAILED|success=false/.test(result),result)
    if (updates) {
        assert.equal(messages.filter(s=>s.startsWith('LIN_GAME_DRAWN game='+id+' ')).length,3,result)
        assert.equal(messages.filter(s=>s.startsWith('LIN_UPDATE version='+recipe.updates.version+' ')).length,2,result)
        for (const mark of ['LIN_UPDATE_REJECTED code=-8','WX_TAMPER_REJECTED','WX_UPDATE_COMMITTED',
            'WX_UPDATE_OFFLINE','WX_UPDATES_DONE']) assert(messages.includes(mark),result)
        console.log('PASS WeChat resource-only update in Chrome: HTTP retry, tamper rejection, verified install, offline restore')
        return
    }
    if (simulate) {
        const count = prefix => messages.filter(line=>line.startsWith(prefix)).length
        assert.equal(count('LIN_GAME_DRAWN game='+id+' '),4,result)
        assert.equal(count('WX_QA_TOUCH_AUDIO_SAVE_RESUME '),2,result)
        assert.equal(count('WX_QA_RESTORE '),4,result)
        assert.equal(count('WX_QA_DONE'),1,result)
        console.log('PASS WeChat QA simulation: 4 boots, 2 touch cycles, PCM, pause, resume, save, backup recovery',Math.round(performance.now()-started)+' ms')
        console.log('Chrome simulation only. Confirm audible playback and account access on a phone.')
        return
    }
    for (const token of ['LIN_GAME_READY game='+id+' ', 'LIN_GAME_DRAWN game='+id+' ', ...recipe.expect,'WX_LIFECYCLE_DONE','WX_GAME_DONE'])
        assert(result.includes(token),'Missing '+token+'\n'+result)
    if (recipe.auto_rotate) {
        for (const name of ['left','portrait','right']) assert(messages.includes('WX_FRAME '+name),result)
        for (const name of recipe.wechat_frames??[]) assert(messages.includes('WX_FRAME '+name),result)
        assert.equal(messages.filter(m=>m.startsWith('LIN_GAME_READY ')).length,1,result)
        console.log('PASS accelerometer-driven portrait and both landscape directions in one game session')
    }
    if (recipe.wechat_resize) {
        const {width,height,dpr}=recipe.wechat_resize
        const [w,h]=recipe.auto_rotate ? [height,width] : [width,height]
        assert(result.includes('WX_RESIZED '+(w*dpr)+'x'+(h*dpr)),result)
        console.log('PASS mini-game resize with safe area, menu capsule and DPR',dpr)
    }
    if (recipe.wechat_pause) {
        const events = [...result.matchAll(new RegExp(recipe.wechat_pause.pattern,'g'))].map(m=>m.slice(1))
        assert.equal(events.length,2,result)
        assert.deepEqual(events[0].slice(0,2),['true','0'],result)
        assert.deepEqual(events[1],['false','1',...events[0].slice(2)],result)
        console.log('PASS one pause and one resume with game state preserved')
    }
    console.log('PASS game.js, WebGL first frame and',recipe.expect.length,'touch checks (Chrome simulation)')
}
inside(root+'/bin/games',folder)
switch (action) {
    case 'check': check(fixed); break
    case 'test': case 'simulate': case 'updates': await test(action); break
    case 'probe': loader(folder+'/probe'); break
    default: throw Error(action)
}
