import {checkManifest,checkFeed} from '../tools/release/feed.mjs'
import fs from 'node:fs'
import {brotliCompressSync,gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {spec, gameOutput, read, json, save, sha, files, inside, exists} from '../tools/shared/host.mjs'
import {checkGameElf} from '../tools/shared/elf.mjs'
import {readZip} from '../tools/shared/archive.mjs'
import {platforms} from '../tools/bundle/main.mjs'

const [cmd,id,src,selection,requireFeed] = process.argv.slice(2)
const output = gameOutput(id)
const targets = {...platforms, android:'android_x86_64','android-arm64':'android_aarch64',ios:'ios_aarch64',macos:'macos_aarch64'}
const bytes = f => fs.readFileSync(f)
const privateFile = /\.(?:pem|key|pfx|keystore|jks)$/i
function audit(key,dir) {
    const base = output+'/'+dir, pkg = base+'/packages', dest = pkg+'/fixed'
    const raw = bytes(base+'/identity.json'), identity = JSON.parse(raw), pem = bytes(base+'/public.txt')
    const apple = ['ios','macos'].includes(key), web = dir.endsWith('_wasm32')
    const target = web?'wasm32-none':dir.slice(dir.indexOf('_')+1)+'-'+dir.split('_')[0]
    assert(identity.channel===(process.env.LIN_RELEASE_CHANNEL||"local") && identity.game===id && identity.lin===spec.lin.version && identity.target===target && identity.mode===(apple||web?'preset':'lbc'),dir)
    const {manifest,expected} = checkManifest(pkg,identity,pem)
    assert.deepEqual(Object.keys(manifest.profiles).map(Number),json(src+'/game.json').profiles.map(p=>p.version))
    expected['addons/godot_lin/identity.json']=raw
    expected['addons/godot_lin/public.txt']=pem
    for (const [name] of files(pkg)) assert(!privateFile.test(name),name)
    let binary
    if (key.startsWith('android') || key==='wechat') {
        const wx = key==='wechat', abi = key==='android-arm64'?'arm64-v8a':'x86_64'
        const zip = readZip(dest+'/'+(wx?'engine/godot.zip':id+'_'+abi.replace('-','_')+'.apk'))
        binary = wx?bytes(dest+'/lin.wasm'):zip.get('lib/'+abi+'/libgame.so').read()
        for (const [name,data] of Object.entries(expected)) assert(zip.get((wx?'':'assets/')+name)?.read().equals(data),name)
        for (const name of zip.keys()) assert(!privateFile.test(name),name)
    } else if (apple) {
        const file = key==='ios'?'libgame.a':'libgame.dylib'
        binary = bytes(dest+'/'+file)
        expected['addons/godot_lin/bin/'+file]=binary
        for (const [name,data] of Object.entries(expected)) assert(bytes(base+'/project/'+name).equals(data),name)
    } else {
        binary = bytes(dest+'/'+(web?'lin.wasm':key==='windows'?'game.dll':'libgame.so'))
        const pack = bytes(dest+'/'+(web?'game':id)+'.pck')
        for (const [name,data] of Object.entries(expected)) assert(pack.includes(data),name)
        assert(!pack.includes('-----BEGIN PRIVATE KEY-----'))
    }
    if (key==='linux' || key.startsWith('android')) checkGameElf(binary,target)
    assert.equal(sha(binary),identity.build)
    const selected = requireFeed==='true' || exists(base+'/feed/current.json') ? checkFeed(base,identity,pem).pointer.version : null
    return {lin:identity.lin,mode:identity.mode,build:identity.build,assets:Object.keys(manifest.assets).length,patches:Object.keys(manifest.patches).length,selected}
}

function sizes(dir) {
    const dest = output+'/'+dir, result = dest+'/sizes.json'
    const prior = exists(result)?json(result).files:{}
    const table = {}, sum = {size:0,gzip_9:0,brotli_11:0}
    for (const [name,file] of files(dest+'/packages/fixed')) {
        const data = bytes(file), sha256 = sha(data)
        table[name] = prior[name]?.sha256===sha256 ? prior[name] : {sha256,size:data.length,
            gzip_9:gzipSync(data,{level:9}).length,brotli_11:brotliCompressSync(data).length}
        for (const k of Object.keys(sum)) sum[k]+=table[name][k]
    }
    assert(table['godot.wasm'] && table['lin.wasm'],dir)
    save(result,{sum,files:table})
    console.log(dir,sum)
}
if (cmd==='web-sizes') {
    for (const key of ['web','web-2d']) sizes(targets[key])
} else {
    const reports = {}, hashes = new Set()
    for (const [key,dir] of Object.entries(targets)) {
        if (selection!=='all' && selection!==key) continue
        reports[dir]=audit(key,dir)
        if (dir.endsWith('_wasm32')) hashes.add(reports[dir].build)
        console.log('PASS',id,dir,'feed',reports[dir].selected)
    }
    assert(Object.keys(reports).length>0 && hashes.size<=1,'Invalid target or mismatched Web modules')
    save(output+'/package_report.json',reports)
}
