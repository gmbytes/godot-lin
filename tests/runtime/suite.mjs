import {statement} from "../release/selection.mjs"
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
const base = path.dirname(root), project = root+'/project'
const dll = project+'/addons/godot_lin/bin/game.dll'
const params = ['--headless','--path',project,'--','--service-suite']
const tmp = temporary(base)
const dir = slash(path.relative(process.cwd(),tmp.dir))
const fixture = dir+'/sources', product = dir+'/out/windows_x86_64'
const blank=/^bin\/games\/tmp_\d+\/blank$/.test(src)
const configSource=json(src+'/game.json')
const profiles = configSource.profiles
const baselineOnly=profiles.length===1
const plan=baselineOnly && exists(src+'/tests/first_update.json') ? json(src+'/tests/first_update.json') : null
const server = http.createServer()
const url = () => 'http://127.0.0.1:'+server.address().port
async function listen() {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
}
function game(args, log) {
    // Spawn the actual test process for interruption. A console wrapper could
    // leave its child running when the test runner terminates the wrapper.
    const binary = ['crash','again','fallback'].includes(args.at(-1)) ? engine.replace('_console.exe','.exe') : engine
    const proc = spawn(binary,[...params,...args],{windowsHide:true,timeout:100000})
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
    assert(status === 0 && output.includes(marker+' PASS') && output.includes('LIN_HANDLES 0') && output.includes('LIN_CONTEXTS 0') &&
        !/ERROR:|WARNING:|CHECK_FAILED/.test(output),output.slice(-2300))
    console.log(output.split('\n').find(line=>line.includes(marker)))
    return output
}
function prepare() {
    for (const part of ['game','hot','resources','game.json','godot/project.godot']) fs.cpSync(src+'/'+part,fixture+'/'+part,{recursive:true})
    if(exists(src+'/ui.json')) {
        fs.copyFileSync(src+'/ui.json',fixture+'/ui.json')
        for(const [name,file] of files(src+'/godot',p=>/^(.godot|framework|addons|packages)(\/|$)/.test(p)))
            if(name.endsWith('.tscn')) write(fixture+'/godot/'+name,fs.readFileSync(file))
    }
    if(exists(src+'/bin/config')) {
        const input=src+'/bin/config'
        for(const [name,file] of files(input)) {
            if(name==='lin.toml' || /^src\/[A-Za-z0-9_]+\.lin$|^data\/(catalog\.json|[A-Za-z0-9_]+\.lcfg)$/.test(name)) {
                write(fixture+'/bin/config/'+name,fs.readFileSync(file))
            }
        }
    }
    if (baselineOnly) {
        assert(plan,'Provide tests/first_update.json for this game or use a three-version test setup')
        assert.match(plan.module,/^game_[a-z_]+$/)
        const base=read(fixture+'/game/rules/'+plan.module+'.lin')
        assert.equal(base.split(plan.expression).length,2,'Update the test expression to match the current rule')
        assert.equal(plan.versions.length,2)
        const original = json(fixture+config(0))
        for (const [i,value] of plan.versions.entries()) {
            const version=i+1
            const data='fixture_v'+version
            const file=fixture+'/hot/'+plan.module+'/v000'+version+'.lin'
            assert(!exists(file))
            write(file,base.replace(plan.expression,()=>value))
            profiles.push({version,data})
            save(fixture+config(version),{...original})
        }
        save(fixture+'/game.json',configSource)
        console.log('Testing first rule updates in a disposable copy of baseline v0')
    }
    assert.deepEqual(profiles.slice(0,3).map(p=>p.version),[0,1,2])
    fs.mkdirSync(product,{recursive:true})
    for (const name of ['game.linmeta','game.dll','identity.json','public.txt','fixed.sha256']) fs.copyFileSync(root+'/'+name,product+'/'+name)
}
function patch(version,onlyData=false) {
    run('bin/tools/workspace.exe',['fixture-patch'],{env:{...process.env,LIN_ARGS:id,LIN_SUITE:cmd,
        LIN_BLANK_TEST:blank?src.split('/')[2]:'',LIN_FIXTURE:path.basename(tmp.dir),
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
    const spec = plan ?? (exists(src+'/tests/live.json') ? json(src+'/tests/live.json') : {})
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
    const now = Date.now(), identity = json(product+'/identity.json')
    function pointer(version,issued,extra={}) {
        const p = {schema:2,release,version,issued,expires:issued+3600000,rollout:10000,cohort:'test',min_api:2,...extra}
        const msg = statement(identity,p)
        const signature = sign('sha256',Buffer.from(msg),read(inside('keys',keys+'/dev_signing_key.pem'))).toString('base64')
        return {...p,signature}
    }
    const good = pointer(2,now)
    const variants = {good,invalid:{...good,version:0},tamper:{...good,rollout:1},
        excluded:pointer(2,now,{rollout:0}),future:pointer(2,now+7200000),expired:pointer(2,now-7200000),
        newapi:pointer(2,now,{min_api:99}),old:pointer(1,now-1),rollback:pointer(0,now+1),
        crash:pointer(1,now+2),fixed:pointer(2,now+3),again:pointer(1,now+4),healed:pointer(2,now+5),repair:pointer(2,now+6),auto:pointer(0,now+7)}
    let interrupted = 0, transient = 0
    const repairs = []
    const rollback = []
    server.on('request',(req,res)=>{
        const [,scenario,...parts] = req.url.split('/')
        if (scenario==='auto') assert.deepEqual(parts.splice(0,4),[identity.game,identity.target,identity.channel,identity.build])
        const name = parts.join('/')
        if (scenario==='rollback') rollback.push(name)
        if (scenario==='repair') repairs.push(name)
        let data = name==='current.json' ? Buffer.from(JSON.stringify(variants[scenario] || good)) : table.get(name)
        if (!data) return res.writeHead(404).end()
        if (scenario==='signature' && name.endsWith('manifest.sig')) { data = Buffer.from(data); data[0]^=1 }
        if (name.endsWith(asset)) {
            if (scenario==='broken') data = Buffer.alloc(data.length)
            if (scenario==='interrupted') {interrupted++; return res.writeHead(503).end()}
            if (scenario==='good' && transient++===0) return res.writeHead(503).end()
        }
        res.writeHead(200,{'Content-Length':data.length}).end(data)
    })
    await listen()
    fs.mkdirSync(dir+'/device')
    const phase = name=>game([url(),tmp.dir+'/device',name],'download_'+name+'.log')
    for (const step of ['first','restart']) await verify(phase(step),'DOWNLOAD_RESULT')
    assert.equal(interrupted,3,'bounded retries')
    assert.equal(transient,2,'transient error recovered')
    async function interrupt(phaseName) {
        const marker = dir+'/device/armed'
        fs.rmSync(marker,{force:true})
        const crash = phase(phaseName)
        try {
            const stop = Date.now()+20000
            while (!exists(marker)) {
                assert(crash.proc.exitCode===null && Date.now()<stop,'Test process did not enter health window: '+phaseName)
                await delay(30)
            }
            assert(exists(dir+'/device/updates/pending.json'))
            if (phaseName==='fallback') assert(exists(dir+'/device/updates/fallback.json'))
            assert(crash.proc.kill(),'Failed to interrupt test process')
        } finally {
            if (crash.proc.exitCode===null && !crash.proc.killed) crash.proc.kill()
            await crash.finished
        }
    }
    await interrupt('crash')
    await verify(phase('recover'),'DOWNLOAD_RESULT')
    await interrupt('again')
    await interrupt('fallback')
    await verify(phase('quarantine'),'DOWNLOAD_RESULT')
    const cached=dir+'/device/updates/releases/'+release+asset
    write(cached,'{}')
    await verify(phase('damaged'),'DOWNLOAD_RESULT')
    assert.deepEqual(fs.readFileSync(cached),table.get(prefix+asset.slice(1)))
    assert.deepEqual(repairs.sort(),['current.json',prefix+'manifest.json',prefix+'manifest.sig',prefix+asset.slice(1)].sort())
    await verify(phase('scheduled'),'DOWNLOAD_RESULT')
    assert(!exists(dir+'/device/updates/pending.json'))
    assert.deepEqual(rollback.sort(),['current.json',prefix+'manifest.json',prefix+'manifest.sig'].sort())
}
async function services() {
    let transient=0, timeout=0
    server.on('request',(req,res)=>{
        if (req.url==='/flaky') {
            transient++
            if (transient===1) return res.writeHead(503,{'Content-Length':0}).end()
            return res.writeHead(200,{'Content-Length':2}).end('ok')
        }
        if (req.url==='/slow') { timeout++; return }
        if (req.url==='/large') return res.writeHead(200,{'Content-Length':16777217}).end('too large')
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
    const output=await verify(game([String(server.address().port)],'services.log'),'SERVICES_RESULT')
    assert.deepEqual([transient,timeout],[2,1],'Only idempotent opt-in requests should be retried')
    const snapshot=tag=>{
        const lines=output.split(/\r?\n/).filter(line=>line.startsWith(tag+' '))
        assert.equal(lines.length,1,tag)
        return JSON.parse(lines[0].slice(tag.length+1))
    }
    const loaded=snapshot('SERVICE_LOADED'), recovered=snapshot('SERVICE_RECOVERED')
    const memory=snapshot('SERVICE_MEMORY')
    for(const key of ['entities','notices','mounts','timers','listeners','requests','assets','leases','preloads']) {
        const row=recovered[key]
        const before=loaded[key]
        for(const sample of [before,row]) {
            assert(sample.limit>0 && sample.used>=0 && sample.used<=sample.peak && sample.peak<=sample.limit,key)
            assert.equal(sample.warning,sample.used*10>=sample.limit*9 || sample.rejected>0,key)
        }
        assert.equal(row.limit,before.limit,key)
        assert(row.peak>=before.peak && row.rejected>=before.rejected,key)
    }
    assert.equal(loaded.entities.used,loaded.entities.limit)
    assert.equal(loaded.notices.used,loaded.notices.limit)
    assert.equal(memory.cache_bytes,loaded.bytes)
    assert.equal(memory.reserved_bytes,loaded.reserved_bytes)
    assert.equal(memory.limit_bytes,loaded.limit_bytes)
    assert.equal(recovered.reserved_bytes,0,'retained a partial file')
    assert(memory.cache_bytes+memory.reserved_bytes<=memory.limit_bytes)
    save(root+'/capacity.json',{game:id,loaded,memory,recovered})
    console.log('PASS simultaneous capacity',loaded.entities.used,'entities,',loaded.mounts.used,'mounts,',
        loaded.notices.used,'notices. Report',root+'/capacity.json')
}
try {
    if (cmd==='services') await services()
    else { prepare(); if(cmd==='updates') await updates(); else await live() }
} finally {
    server.closeAllConnections()
    server.close()
    tmp.close()
}
