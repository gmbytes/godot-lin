// Each test runs GameRuntime in a real Godot process. HTTP fixtures bind only to loopback.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {createHash, sign} from 'node:crypto'
import {once} from 'node:events'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {engine,json,read,save,write,digest,files,slash,temporary,exists,inside,run} from '../../tools/shared/host.mjs'

const [cmd,id,src,root,keys,compiler] = process.argv.slice(2)
const base = path.dirname(root), dll = src+'/godot/addons/godot_lin/bin/game.dll'
const script = path.resolve('tests/runtime/'+cmd+'.gd')
const params = ['--headless','--path',src+'/godot','--script',script,'--','--service-suite']
const tmp = temporary(base)
const dir = slash(path.relative(process.cwd(),tmp.dir))
const fixture = dir+'/sources', product = dir+'/out/windows_x86_64'
const profiles = json(src+'/game.json').profiles
const server = http.createServer()
const url = () => 'http://127.0.0.1:'+server.address().port
async function listen() {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
}
function game(args, log) {
    const proc = spawn(engine,[...params,...args],{windowsHide:true,timeout:100000})
    let output = ''
    for (const stream of [proc.stdout,proc.stderr]) stream.on('data',data=>{output+=data})
    const finished = once(proc,'close').then(([status])=>{
        write(root+'/'+log,output)
        return {status,output}
    })
    return {proc,finished}
}
async function verify(session,marker) {
    const {status,output} = await session.finished
    assert(status === 0 && output.includes(marker+' PASS') && output.includes('LIN_HANDLES 0') &&
        !/ERROR:|WARNING:|CHECK_FAILED/.test(output),output.slice(-2300))
    console.log(output.split('\n').find(line=>line.includes(marker)))
    return output
}
function prepare() {
    assert.deepEqual(profiles.slice(0,3).map(p=>p.version),[0,1,2])
    for (const part of ['fixed','hot','resources','game.json']) fs.cpSync(src+'/'+part,fixture+'/'+part,{recursive:true})
    fs.mkdirSync(product,{recursive:true})
    for (const name of ['game.linmeta','game.dll','identity.json','public.txt','fixed.sha256']) fs.copyFileSync(root+'/'+name,product+'/'+name)
}
function patch(version,onlyData=false) {
    run('bin/tools/workspace.exe',['fixture-patch'],{env:{...process.env,LIN_ARGS:id,LIN_FIXTURE:path.basename(tmp.dir),
        LIN_PROFILE:String(version),LIN_ONLY_DATA:onlyData?'1':'0'}})
    const key = json(product+'/feed/current.json').release
    return product+'/feed/updates/'+key
}
function config(version) {return '/resources/config/'+profiles[version].data+'.json'}
function incompatible() {
    const spec = src+'/tests/incompatible.json'
    if (!exists(spec)) return
    const copy = dir+'/negative'
    fs.cpSync(root+'/source',copy,{recursive:true,filter:p=>path.basename(p)!=='.lin'})
    for (const [name,[old,next]] of Object.entries(json(spec))) {
        const file = inside(copy,copy+'/'+name)
        assert(name.endsWith('.lin') && read(file).split(old).length===2,name)
        write(file,read(file).replace(old,()=>next))
    }
    const r = spawnSync(path.resolve(compiler),['patch','--baseline',path.resolve(root+'/game.linmeta'),'--patch-id','9','-o','bad.lbc'],
        {cwd:copy,encoding:'utf8',timeout:60000})
    const output = r.stdout+r.stderr
    write(root+'/incompatible.log',output)
    assert(r.status && output.includes('signature changed') && !exists(copy+'/bad.lbc'),output)
}
async function live() {
    incompatible()
    const hash = digest(dll)
    const spec = exists(src+'/tests/live.json') ? json(src+'/tests/live.json') : {}
    save(product+'/probe.json',spec)
    const session = game([slash(path.resolve(product))],'live_test.log')
    async function wait(i) {
        const end = Date.now()+35000
        while (!exists(product+'/done'+i)) {
            assert(Date.now()<end && session.proc.exitCode===null,'No acknowledgement for step '+i)
            await delay(50)
        }
    }
    try {
        await wait(0)
        if (spec.file) {
            const file = inside(fixture+'/hot',fixture+'/'+spec.file)
            assert(read(file).includes(spec.old))
            write(file,read(file).replaceAll(spec.old,spec.new))
        }
        let damaged,original
        for (let i=1;i<=5;i++) {
            if (i<=2) patch(i)
            if (i===3) {
                const f = fixture+config(2)
                save(f,{...json(f),resource_probe:23})
                patch(2,true)
            }
            if (i===4) {
                damaged = patch(1,true)+config(1)
                original = fs.readFileSync(damaged)
                write(damaged,'{}')
            }
            if (i===5) {write(damaged,original); patch(0)}
            write(product+'/step'+i,'1')
            await wait(i)
        }
        const text = await verify(session,'LIVE_RESULT')
        assert.equal(text.split('LIN_PATCH ').length,3)
        assert.equal(text.split('LIN_EXIT').length,2)
        assert.equal(digest(dll),hash)
    } finally {
        if (session.proc.exitCode===null) session.proc.kill()
        await session.finished
    }
}
async function updates() {
    const asset = config(2)
    save(fixture+asset,{...json(fixture+asset),download_probe:true})
    const folder = patch(2)
    const release = digest(folder+'/manifest.json')
    const prefix = 'updates/'+release+'/'
    const table = new Map([...files(folder)].map(([name,file])=>[prefix+name,fs.readFileSync(file)]))
    const now = Date.now(), build = json(product+'/identity.json').build
    function pointer(version,issued) {
        const msg = ['lin-update-v1',build,release,version,issued].join('|')
        const signature = sign('sha256',Buffer.from(msg),read(inside('keys',keys+'/dev_signing_key.pem'))).toString('base64')
        return {release,version,issued,signature}
    }
    const good = pointer(2,now)
    const variants = {good,invalid:{...good,version:0},old:pointer(1,now-1),rollback:pointer(0,now+1)}
    const rollback = []
    server.on('request',(req,res)=>{
        const [,scenario,...parts] = req.url.split('/')
        const name = parts.join('/')
        if (scenario==='rollback') rollback.push(name)
        let data = name==='current.json' ? Buffer.from(JSON.stringify(variants[scenario] || good)) : table.get(name)
        if (!data) return res.writeHead(404).end()
        if (scenario==='signature' && name.endsWith('manifest.sig')) { data = Buffer.from(data); data[0]^=1 }
        if (name.endsWith(asset)) {
            if (scenario==='broken') data = Buffer.alloc(data.length)
            if (scenario==='interrupted') return res.writeHead(503).end()
        }
        res.writeHead(200,{'Content-Length':data.length}).end(data)
    })
    await listen()
    fs.mkdirSync(dir+'/device')
    for (const phase of ['first','restart']) await verify(game([url(),tmp.dir+'/device',phase],'download_'+phase+'.log'),'DOWNLOAD_RESULT')
    assert.deepEqual(rollback.sort(),['current.json',prefix+'manifest.json',prefix+'manifest.sig'].sort())
}
async function services() {
    server.on('request',(req,res)=>{
        if (req.url!=='/fixture') return res.writeHead(404).end()
        res.writeHead(200,{'Content-Length':14,'Content-Type':'text/plain'}).end('lin-local-test')
    })
    server.on('upgrade',(req,socket,head)=>{
        if (req.url!=='/socket') return socket.destroy()
        const key = createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
        socket.setTimeout(6000,()=>socket.destroy())
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+key+'\r\n\r\n')
        let buf = head
        socket.on('error',()=>socket.destroy())
        socket.on('data',part=>{
            buf = Buffer.concat([buf,part])
            if (buf.length<6) return
            const n = buf[1]&127
            if (buf[0]!==129 || !(buf[1]&128) || n>125) return socket.end()
            if (buf.length<6+n) return
            const payload = buf.subarray(6,n+6).map((b,i)=>b^buf[2+i%4])
            socket.write(Buffer.concat([Buffer.from([129,n]),payload]))
            buf = buf.subarray(n+6)
        })
    })
    await listen()
    await verify(game([String(server.address().port)],'services.log'),'SERVICES_RESULT')
}
try {
    if (cmd==='services') await services()
    else { prepare(); if(cmd==='updates') await updates(); else await live() }
} finally {
    server.closeAllConnections()
    server.close()
    tmp.close()
}
