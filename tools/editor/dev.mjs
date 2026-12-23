// Windows development session. Never import into the source tree or publish to dist.
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {root,gameDirectory,slash,engine,inside,temporary,read,write,digest,files} from '../shared/host.mjs'
import {paths,inputs,snapshot,choose,promote,previewRoots,ignorePreviewInput} from './preview.mjs'

const [id,...flags]=(process.env.LIN_ARGS||'').trim().split(/\s+/)
const bench=flags[0]==='--bench'
const check=flags[0]==='--check' || bench
const settleMs=180
assert(!flags.length || (flags.length===1 && check) ||
    (flags.length===2 && flags[0]==='--version' && /^\d+$/.test(flags[1])), 'just dev <game> [--check | --version n]')
const version=flags[1]===undefined?undefined:Number(flags[1])
const game=paths(id)
const name=slash(path.relative(root,game)) || '.'
const env={...process.env,LIN_ARGS:id,LIN_RELEASE_CHANNEL:'local',LIN_RELEASE_ROLLOUT:'10000'}
for (const key of ['LIN_RELEASE_ISSUED_MS','LIN_RELEASE_TTL','LIN_RELEASE_COHORT','LIN_SIGNING_KEY']) delete env[key]

class Session {
    constructor() {
        this.work=temporary(root+'/bin/games/'+id+'/dev')
        this.src=this.work.dir+'/snapshot'
        this.out=this.work.dir+'/out/windows_x86_64'
        this.accepted=this.work.dir+'/accepted'
        this.env={...env,LIN_DEV_SESSION:path.basename(this.work.dir),APPDATA:this.work.dir+'/appdata'}
        fs.mkdirSync(this.accepted)
        this.activeProfile=0
        this.lines=[]
        this.confirmed=''
    }
    map(line) {
        return slash(line).replaceAll(this.src+'/',name+'/').replaceAll(slash(path.relative(root,this.src))+'/',name+'/')
    }
    async build(action,{version=-1,dataOnly=false}={}) {
        const proc=spawn(root+'/bin/tools/workspace.exe',[action],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],
            env:{...this.env,LIN_DEV_RELEASE:this.confirmed,LIN_PROFILE:String(version),LIN_ONLY_DATA:dataOnly?'1':'0'}})
        const messages=[]
        for (const stream of [proc.stdout,proc.stderr]) {
            createInterface({input:stream}).on('line',line=>messages.push(this.map(line)))
        }
        const [status]=await once(proc,'close')
        if(status!==0) throw Error(messages.join('\n') || 'Build failed with status '+status)
    }
    async startProbe() {
        this.requests=[]
        this.server=http.createServer((req,res)=>{
            if (req.method!=='GET') return res.writeHead(405).end()
            this.requests.push(req.url)
            if (this.requests.length>64) this.requests.shift()
            if (req.url==='/ok') { this.retried=false; return res.writeHead(200).end('OK') }
            if (req.url==='/retry') {
                if (this.retried) return res.writeHead(200).end('OK')
                this.retried=true
                return res.writeHead(503).end()
            }
            if (req.url==='/timeout' || req.url==='/cancel') {
                const delayed=setTimeout(()=>res.writeHead(200).end('late'),5000)
                res.on('close',()=>clearTimeout(delayed))
                return
            }
            res.writeHead(404).end()
        })
        this.server.listen(0,'127.0.0.1')
        await once(this.server,'listening')
        this.env.LIN_PROBE_PORT=String(this.server.address().port)
        this.env.LIN_PROBE_AUTO=check && !bench?'1':'0'
    }
    async start(state) {
        snapshot(this.src,state)
        await this.build('dev-build')
        this.applied=state
        await this.startProbe()
        const args=['--path',this.out+'/project','--','--watch='+this.accepted]
        if (check) args.unshift('--headless')
        if (check && !bench && fs.existsSync(game+'/tests/editor.json')) {
            for (const arg of JSON.parse(read(game+'/tests/editor.json')).preview_args??[]) {
                assert(/^--preview-[a-z-]+$/.test(arg),'invalid preview flag')
                args.push(arg)
            }
        }
        this.app=spawn(engine,args,{cwd:root,env:this.env,windowsHide:true,stdio:['ignore','pipe','pipe']})
        this.closed=once(this.app,'close')
        for (const stream of [this.app.stdout,this.app.stderr]) {
            createInterface({input:stream}).on('line',line=>{
                const profile=line.match(/(?:\[INFO\] Version |LIN_UPDATE version=)(\d+)/)
                if(profile) this.activeProfile=Number(profile[1])
                this.lines.push(line)
                if (this.lines.length>512) this.lines.shift()
                if (!check || /LIN_UPDATE|LIN_NET|ERROR:/.test(line)) console.log(line)
            })
        }
        await this.waitFor(/LIN_GAME_READY /)
        if (check && !bench) {
            const status=await this.waitFor(/LIN_NET (PASS|FAIL|SKIP)/)
            const configured=JSON.parse(read(this.src+'/game.json')).features??[]
            if (status.includes('SKIP')) assert(!configured.some(f=>['settings','confirm','loading','retry'].includes(f)),status)
            else {
                assert(status.includes('PASS'),status+' '+this.requests)
                assert.deepEqual(this.requests,['/ok','/timeout','/retry','/retry','/cancel'])
            }
        }
    }
    async waitFor(pattern) {
        const end=Date.now()+20000
        while(Date.now()<end && this.app.exitCode===null) {
            const index=this.lines.findIndex(line=>pattern.test(line)||/ERROR:|LIN_UPDATE_REJECTED/.test(line))
            if (index>=0) {
                this.lastOutput=this.lines.splice(0,index+1)
                const line=this.lastOutput.at(-1)
                if (pattern.test(line)) return line
                throw Error(line)
            }
            await delay(25)
        }
        throw Error('Game stopped or timed out waiting for '+pattern+'\n'+this.lines.slice(-12).join('\n'))
    }
    async activate(options,current) {
        const started=performance.now()
        await this.build('dev-patch',options)
        const signed=performance.now()
        const result=promote(this.out,this.accepted,current)
        if (!result) return false
        assert.equal(result.version,options.version)
        const line=await this.waitFor(new RegExp('LIN_UPDATE version='+result.version+' generation='))
        assert(!line.includes('REJECTED'))
        this.confirmed=result.release
        if (check) console.log('PREVIEW_STAGE build='+Math.round(signed-started)+' commit='+Math.round(performance.now()-signed))
        return true
    }
    async close() {
        if (this.app) {
            if (this.app.exitCode===null) this.app.kill()
            await this.closed
        }
        if (this.server) {
            this.server.closeAllConnections()
            this.server.close()
        }
        this.work.close()
    }
}

async function regression() {
    const state=inputs(game)
    const session=new Session()
    try {
        await session.start(state)
        const fixed=session.out+'/game.dll'
        const original=digest(fixed)
        const data=inside(session.src,session.src+'/resources/config/'+state.profiles[0].data+'.json')
        const pointer=session.accepted+'/current.json'
        const initial=read(data)
        write(data,initial+'\n')
        assert(!await session.activate({version:0,dataOnly:true},()=>false))
        assert(!fs.existsSync(pointer),'A superseded build became visible')
        write(data,initial+'\n\n')
        assert(await session.activate({version:0,dataOnly:true},()=>true))
        if (fs.existsSync(game+'/tests/editor.json') && JSON.parse(read(game+'/tests/editor.json')).preview_table) {
            const {checkConfig}=await import('../../tests/editor/config.mjs')
            await checkConfig(session,state)
        }
        const accepted=digest(pointer)
        const latest=state.profiles.at(-1).version
        const rule=[...files(session.src+'/hot')].find(([file])=>file.endsWith('.lin'))
        if (rule) {
            const originalRule=read(rule[1])
            write(rule[1],originalRule+'\npub fun BrokenPreview() -> I64 { return ( }\n')
            await assert.rejects(session.activate({version:latest},()=>true),err=>{
                assert(err.message.includes(name+'/hot/'+rule[0]),err.message)
                return true
            })
            assert.equal(digest(pointer),accepted)
            assert.equal(session.app.exitCode,null)
            write(rule[1],originalRule)
        }
        assert(await session.activate({version:latest},()=>true))
        if (rule) {
            const last=session.confirmed
            // Supersede a *valid* rule change. A later config-only save must retain
            // the acknowledged rule bytes, even though the scratch feed advanced.
            const source=read(rule[1])
            const before=JSON.parse(read(session.accepted+'/updates/'+last+'/manifest.json')).patches
            write(rule[1],source+'\n// build displaced by the next save\n')
            assert(!await session.activate({version:latest},()=>false))
            assert.equal(session.confirmed,last)
            write(rule[1],source)
            write(data,initial+'\n\n\n')
            assert(await session.activate({version:latest,dataOnly:true},()=>true))
            const after=JSON.parse(read(session.accepted+'/updates/'+session.confirmed+'/manifest.json')).patches
            assert.deepEqual(after,before)
        }
        assert.equal(digest(fixed),original)
        assert.equal(inputs(game).tag,state.tag)
        console.log('PASS local save preview, stale result discarded, resources activated,'+
            (rule?' source-mapped compiler rejection,':'')+' v'+latest+' active in same process, fixed binary unchanged')
    } finally { await session.close() }
}

// Take the measurement in an isolated working copy. Exercise a real filesystem
// event, debounce, source hashing, compilation/signing, and the Godot acknowledgement.
async function benchmark() {
    const {measure}=await import('./measure.mjs')
    const session=new Session()
    const original=inputs(game)
    const edits=session.work.dir+'/edits/snapshot'
    const latest=original.profiles.at(-1)
    try {
        await session.start(original)
        const fixed=digest(session.out+'/game.dll')
        snapshot(edits,original)
        const run=async (file,value,onlyData)=>{
            let observed
            const event=new Promise(resolve=>observed=resolve)
            const watcher=fs.watch(file,()=>observed(true))
            let limit
            try {
                write(file,value)
                const timer=new Promise(resolve=>limit=setTimeout(()=>resolve(false),5000))
                assert(await Promise.race([event,timer]),'Missed file save')
            } finally { clearTimeout(limit); watcher.close() }
            await delay(settleMs)
            const state=inputs(edits)
            assert.notEqual(state.tag,session.applied.tag)
            const options=choose(state,session.applied,latest.version)
            assert.equal(options.dataOnly,onlyData)
            snapshot(session.src,state)
            assert(await session.activate(options,()=>inputs(edits).tag===state.tag))
            session.applied=state
        }
        const config=inside(edits,edits+'/resources/config/'+latest.data+'.json')
        const data=read(config)
        await measure(id,'config',2000,i=>run(config,data+' '.repeat(i+1)+'\n',true))
        const spec=game+'/tests/editor.json'
        const rule=fs.existsSync(spec) && JSON.parse(read(spec)).preview_rule
        if (rule) {
            assert(/^game_[a-z_]+\/v[0-9]+\.lin$/.test(rule.file))
            const file=inside(edits+'/hot',edits+'/hot/'+rule.file)
            const old=read(file)
            assert.equal(old.split(rule.before).length,2)
            assert.notEqual(rule.before,rule.after)
            await measure(id,'rule',5000,i=>run(file,i%2?old:old.replace(rule.before,rule.after),false))
        } else console.log('SKIP rule measurement: no tests/editor.json preview_rule')
        assert.equal(digest(session.out+'/game.dll'),fixed)
        assert.equal(inputs(game).tag,original.tag)
    } finally { await session.close() }
}

async function watch() {
    let session, active, timer, revision=0, restart=false, closed=false, requestedAt=Date.now()
    const watchers=[]
    const input=createInterface({input:process.stdin})
    let done
    const end=new Promise(resolve=>done=resolve)
    function stop() { closed=true; clearTimeout(timer); done() }
    function schedule(rebuild=false) {
        if (closed) return
        requestedAt=Date.now()
        revision++
        restart ||= rebuild
        clearTimeout(timer)
        timer=setTimeout(drain,settleMs)
    }
    async function refresh(ticket) {
        const state=inputs(game)
        // The first export replaces the empty cfg package with concrete Lin types.
        // Keep the current game alive until the newly compiled host is ready.
        const firstExport=session && session.applied.tableRelease===undefined && state.tableRelease!==undefined
        if (!session || restart || firstExport) {
            if (firstExport) console.log('First table export detected. Rebuilding the preview with generated Lin types.')
            restart=false
            const next=new Session()
            try {
                await next.start(state)
                if (closed || ticket!==revision || inputs(game).tag!==state.tag) {
                    restart=true
                    await next.close()
                    if (!closed && ticket===revision) schedule(true)
                    return
                }
            } catch (err) { await next.close(); throw err }
            const previous=session
            session=next
            next.closed.then(()=>{ if (session===next) stop() })
            if (previous) await previous.close()
            console.log('Preview ready. Save resources or hot rules. F4 checks the local network fixture. Type r + Enter to rebuild, q + Enter to quit.')
            if (version===undefined || version===0) return
        } else if(state.tag===session.applied.tag) return
        const options=choose(state,session.applied,version,session.activeProfile)
        snapshot(session.src,state)
        const current=()=>!closed && ticket===revision && state.tag===inputs(game).tag
        if (await session.activate(options,current)) {
            session.applied=state
            console.log('Activated v'+options.version+' in '+(Date.now()-requestedAt)+' ms')
        } else if(!closed && ticket===revision) schedule()
    }
    async function drain() {
        if (active || closed) return
        const ticket=revision
        active=refresh(ticket).catch(err=>console.error(err.message))
        await active
        active=null
        if (!closed && ticket!==revision) { clearTimeout(timer); timer=setTimeout(drain,settleMs) }
    }
    try {
        for (const dir of [game,...previewRoots]) {
            const watcher=fs.watch(gameDirectory(dir),{recursive:true},(_,file)=>{
                const path=slash(file||'')
                if (dir===game && path.startsWith('bin/')) {
                    if(path==='bin/config/data/catalog.json' || path==='bin/config') schedule()
                    return
                }
                if (path && (ignorePreviewInput(dir,path) || dir===game && !/^((?:game|ui)\.json$|game\b|godot\b|hot\b|resources\b|tests\/host\b)/.test(path))) return
                schedule()
            })
            watcher.on('error',err=>{console.error(err.message);stop()})
            watchers.push(watcher)
        }
        input.on('line',line=>{if (line.trim()==='r') schedule(true); if (line.trim()==='q') stop()})
        process.once('SIGINT',stop)
        process.once('SIGTERM',stop)
        schedule(true)
        await end
    } finally {
        closed=true
        clearTimeout(timer)
        input.close()
        for(const watcher of watchers) watcher.close()
        await active
        if(session) await session.close()
    }
}

if (bench) await benchmark()
else if (check) await regression()
else await watch()
