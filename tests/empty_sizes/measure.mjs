// Sizes for the isolated probes only. Keep installers and raw app directories distinct.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {brotliCompressSync,gzipSync,constants} from 'node:zlib'
import {root,engine,spec,exists,read,write,json,save,sha,digest,run,files,temporary,inside,slash} from '../../tools/shared/host.mjs'
import {readZip,writeZip} from '../../tools/shared/archive.mjs'
import {platforms} from '../../tools/bundle/main.mjs'

const out = 'bin/empty_sizes', game = 'bin/games/empty_probe'
const mac = game+'/macos_aarch64'
const kind = ['bare','lin']
const targets = [...Object.values(platforms),'android_x86_64','android_aarch64','macos_aarch64']
const measurements = out+'/measurements.json'
const raw = file=>fs.readFileSync(file)
const total = (entries,k)=>Object.values(entries).reduce((n,row)=>n+row[k],0)
const marker = out+'/authored/empty_probe/.lin_generated'
function check() {
    inside(root+'/bin',game)
    inside(root+'/bin',out)
    assert(exists(marker) && !exists('games/empty_probe') && !exists('examples/empty_probe'),'Build the isolated probe first')
}
function macArchive(mode) {
    const tpl = 'bin/deps/templates/macos.zip'
    assert.equal(digest(tpl),'f96640cbbf5c126cd32f021459a08635e184aa04a7d98aabf10cbaec97946197')
    const base = out+'/macos/'+mode
    const tmp = temporary(base)
    try {
        const src = tmp.dir+'/project'
        if (mode==='lin') {
            fs.cpSync(mac+'/project',src,{recursive:true})
            const addon = src+'/addons/godot_lin'
            fs.appendFileSync(addon+'/game.gdextension','\nwindows.x86_64 = "res://addons/godot_lin/bin/game.dll"\n')
            fs.copyFileSync(game+'/windows_x86_64/game.dll',addon+'/bin/game.dll')
        } else {
            write(src+'/project.godot',read(out+'/authored/empty_probe/godot/project.godot'))
            write(src+'/main.tscn','[gd_scene format=3]\n\n[node name="Main" type="Node"]\n')
        }
        const preset = read('framework/platforms/desktop/export_presets.cfg').split('[preset.0.options]')[0]
        write(src+'/export_presets.cfg',preset.replaceAll('@NAME@','macOS')+`[preset.0.options]
custom_template/release="${slash(path.resolve(tpl))}"
custom_template/debug="${slash(path.resolve(tpl))}"
binary_format/architecture="arm64"
application/bundle_identifier="org.godotengine.lin.emptyprobe"
codesign/codesign=0
notarization/notarization=0
debug/export_console_wrapper=0
`)
        const dest = tmp.dir+'/empty_probe.zip'
        for (const [name,args] of [['import',['--import']],['export',['--export-release','macOS',dest]]]) {
            const log = run(engine,['--headless','--path',src,...args],{log:base+'/'+name+'.log'})
            assert(!log.includes('ERROR:'),log.slice(-1300))
        }
        const zip = readZip(dest)
        for (const item of zip.values()) item.read()
        const pick = suffix=>[...zip].find(([name])=>name.endsWith(suffix))?.[1].read()
        const exe = pick('/Contents/MacOS/empty_probe')
        assert(exe.readUInt32LE(0)===0xfeedfacf && exe.readUInt32LE(4)===0x0100000c)
        assert(![...zip.keys()].some(name=>name.endsWith('.dll')))
        const library = pick('/libgame.dylib')
        assert.equal(!!library,mode==='lin')
        if (library) {
            assert(library.equals(raw(mac+'/packages/fixed/libgame.dylib')))
            assert(pick('.pck').includes(raw(mac+'/identity.json')))
        }
        fs.renameSync(dest,base+'/empty_probe.zip')
        console.log('PASS macOS',mode)
    } finally { tmp.close() }
}

function dir(target,mode) {
    if (target==='macos_aarch64') return out+'/macos/'+mode
    return game+'/'+target+(mode==='lin'?'/packages/fixed':'/bare/fixed')
}
function size(target,mode) {
    const folder = dir(target,mode)
    const android = target.startsWith('android_')
    const packaged = android || target==='macos_aarch64'
    const web = target.endsWith('_wasm32')
    const entries = {}
    const bodies = []
    for (const [name,file] of files(folder)) {
        if (packaged && !(android?/\.apk$/:/\.zip$/).test(name)) continue
        if (name.endsWith('_smoke.apk')) continue
        const body = raw(file)
        const info = {bytes:body.length,sha256:sha(body)}
        if (web) {
            info.gzip = gzipSync(body,{level:9}).length
            info.brotli = brotliCompressSync(body,{params:{[constants.BROTLI_PARAM_QUALITY]:6}}).length
        }
        bodies.push([name,body])
        entries[name]=info
    }
    assert(bodies.length,folder)
    let archive
    if (packaged) {
        assert.equal(bodies.length,1)
        archive = folder+'/'+bodies[0][0]
    } else {
        const binary = web?'lin.wasm':target==='windows_x86_64'?'game.dll':'libgame.so'
        assert.equal(Object.hasOwn(entries,binary),mode==='lin',binary)
        if (entries[binary]) assert.equal(entries[binary].sha256,json(game+'/'+target+'/identity.json').build)
        archive = inside(out,out+'/'+target+'_'+mode+'.zip')
        writeZip(archive,bodies)
    }
    const result = {files:entries,bytes:total(entries,'bytes'),archive_bytes:fs.statSync(archive).size}
    if (web) Object.assign(result,{gzip:total(entries,'gzip'),brotli:total(entries,'brotli')})
    return result
}
function measure() {
    const results = {}
    for (const target of targets) {
        if (!kind.every(mode=>exists(dir(target,mode)))) continue
        results[target] = Object.fromEntries(kind.map(mode=>[mode,size(target,mode)]))
        console.log(target,results[target].lin.bytes-results[target].bare.bytes,'bytes overhead')
    }
    const lib = game+'/ios_aarch64/packages/fixed/libgame.a'
    const ios = exists(lib)?{bytes:fs.statSync(lib).size,sha256:digest(lib)}:null
    assert(ios || Object.keys(results).length,'Build both groups for at least one platform')
    save(measurements,{lin:spec.lin.version,godot:spec.godot.version,results,ios})
}
function report() {
    const {lin,godot,results,ios} = json(measurements)
    const rows = ['# 空包体积对照','',`Godot ${godot} · Lin ${lin}。单位为字节，仅列出完成两组构建的平台。`,'',
        '| 目标 | 空场景 | 含 Lin | 增量 | 归档增量 |','|---|---:|---:|---:|---:|']
    for (const [name,{bare:b,lin:l}] of Object.entries(results)) {
        rows.push(`| ${name} | ${b.bytes} | ${l.bytes} | ${l.bytes-b.bytes} | ${l.archive_bytes-b.archive_bytes} |`)
        for (const key of ['gzip','brotli']) if (l[key]) rows.push(`| ${name} ${key} | ${b[key]} | ${l[key]} | ${l[key]-b[key]} | — |`)
    }
    rows.push('','桌面与 Web 按目录计，另列 ZIP 增量。Android 按 APK、macOS 按未签名 ZIP 计。Web 逐文件压缩采用 gzip 9 和 Brotli 6。')
    if (ios) rows.push('',`iOS 仅测静态库 libgame.a，${ios.bytes} 字节。`)
    write(out+'/report.md',rows.join('\n')+'\n')
    console.log(rows.join('\n'))
}
check()
switch (process.argv[2]) {
    case 'build-mac': for (const mode of kind) macArchive(mode); break
    case 'measure': measure(); break
    case 'report': report(); break
    default: throw Error('Expected build-mac, measure or report')
}
