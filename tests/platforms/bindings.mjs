// 用裸 WASM 在真实 Godot Web 模板和小游戏的 game.js 入口执行同一套场景测试。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {brotliDecompressSync} from 'node:zlib'
import {captureChrome} from './web.mjs'
import {engine, read, write, run, temporary} from '../../tools/shared/host.mjs'
import {readZip} from '../../tools/shared/archive.mjs'

const src = 'plugins/godot-lin-binding'
const base = 'bin/reports/bindings'
const temp = temporary(base,'scene_')
const archive = process.argv[2]
const project = temp.dir+'/project'
const web = temp.dir+'/web', mini = temp.dir+'/mini', wx = temp.dir+'/wechat'
const copy = (from,to) => write(to,fs.readFileSync(from))
const page = read('framework/platforms/web/index.html').replaceAll('@WIDTH@','960').replaceAll('@HEIGHT@','540')
    .replaceAll('@RATIO_W@','177.78').replaceAll('@RATIO_H@','56.25').replaceAll('@TITLE@','Binding')
function godot(args,log) {
    const lines=run(engine,['--headless','--path',project,...args],{log:base+'/'+log+'.log'})
    assert.doesNotMatch(lines,/SCRIPT ERROR|ERROR:|Parse Error/,lines.slice(-1800))
}
async function verify(name,dir,transform) {
    const messages = await captureChrome(base,dir,{transform,query:'?smoke=1',
        finished:/BINDING_PASS|BINDING_FAIL|SCRIPT ERROR|MINI_START_FAILED/})
    const result = messages.join('\n')
    write(base+'/'+name+'.log',result+'\n')
    assert.doesNotMatch(result,/BINDING_FAIL|ERROR:|SCRIPT ERROR|MINI_START_FAILED|WEB_FAILURE/)
    assert.match(result,/BINDING_PASS Web/)
    console.log(name, messages.find(line=>line.includes('BINDING_PASS')))
}

try {
    for (const file of fs.readdirSync(src+'/tests/project')) {
        if (/\.(gd|tscn|godot|tres)$/.test(file)) copy(src+'/tests/project/'+file,project+'/'+file)
    }
    copy('framework/fixed/game_bootstrap/backend.gd',project+'/backend.gd')
    copy(src+'/src/schema.json',project+'/framework/godot_binding/schema.json')
    copy(src+'/web/scene.gd',project+'/framework/godot_binding/scene.gd')
    copy('framework/platforms/web/export_presets.cfg',project+'/export_presets.cfg')
    godot(['--import'],'import')
    const template = readZip(archive)
    for (const [file,entry] of template) {
        if (/^godot[\w.]*\.(js|wasm)$/.test(file)) write(web+'/'+file,entry.read())
    }
    write(web+'/index.html',page)
    copy(src+'/bin/probe.wasm',web+'/lin.wasm')
    write(web+'/lin_host.js',read(src+'/web/bridge.js')+'\n'+read('framework/platforms/web/lin_host.js'))
    godot(['--export-pack','Web',web+'/game.pck'],'pack_web')
    await verify('web',web)

    const input = temp.dir+'/input'
    for (const file of ['lin.wasm','lin_host.js']) copy(web+'/'+file,input+'/'+file)
    godot(['--export-pack','Web',input+'/godot.zip'],'pack_wechat')
    run(process.execPath,['tools/exporters/wechat/template.mjs',archive,input])
    run('bin/tools/mini.exe',['export',input,mini,'touristappid','landscape'])
    for (const file of ['lin.wasm','lin_host.js','lin_boot.js','adapter.js','game.js','js/libs/godot.js'])
        copy(mini+'/'+file,wx+'/'+file)
    copy(mini+'/engine/godot.zip',wx+'/godot.zip')
    write(wx+'/godot.wasm',brotliDecompressSync(fs.readFileSync(mini+'/engine/godot.wasm.br')))
    write(wx+'/index.html',page)
    write(wx+'/wechat_game.js',read('tests/platforms/wechat_game.js').replace("await waitFor('LIN_GAME_DRAWN')","await waitFor('BINDING_PASS')"))
    write(wx+'/touch.json','[]')
    await verify('wechat',wx, html=>html.split('<script')[0]+'<script type="module" src="wechat_game.js"></script></body></html>')
} finally { temp.close() }
