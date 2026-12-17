import assert from 'node:assert/strict'
import fs from 'node:fs'
import {digest,inside,json,read,write} from '../../tools/shared/host.mjs'
import {checkFeed} from '../../tools/release/feed.mjs'
import {captureChrome} from './web.mjs'

// Only a signed local fixture and its payloads are served on the loopback host.
export function updateFixture(folder,dir) {
    const identity = json(folder+'/identity.json')
    assert.equal(identity.channel,'local')
    assert.equal(identity.mode,'preset')
    const {raw,pointer,payloads} = checkFeed(folder,identity,read(folder+'/public.txt'))
    assert.notEqual(pointer.release,digest(folder+'/packages/manifest.json'))
    const feed = dir+'/feed'
    write(inside(dir,feed+'/current.json'),raw)
    for (const [name,data] of payloads) write(inside(dir,feed+'/updates/'+pointer.release+'/'+name),data)
    return {prefix:['https://fixtures.invalid/updates',identity.game,identity.target,identity.channel,identity.build].join('/')+'/',
        version:pointer.version, release:pointer.release, assets:payloads.size-2}
}

// This code runs only in the isolated Chrome test page. Route the synthetic
// HTTPS origin to the local HTTP server. Godot still owns HTTPClient and IDBFS.
function probe(feed) {
    const native=window.fetch.bind(window)
    const pass=Number(sessionStorage.getItem('web-update-pass')||0)
    let pending=Promise.resolve()
    let applied=false, pulls=0
    const report=message=>{
        pending=pending.then(()=>native('/__test',{method:'POST',body:String(message)}))
        return pending
    }
    window.fetch=(request,options)=>{
        const url=(request.url||String(request)).replace('fixtures.invalid:443/','fixtures.invalid/')
        if (!url.startsWith(feed.prefix)) return native(request,options)
        const rel=url.slice(feed.prefix.length)
        report('WEB_UPDATE_GET '+rel)
        if (pass>0) {
            if (!applied || rel!=='current.json') report('WEB_FAILURE checked network before offline restore')
            if (++pulls===3) {
                if (pass===1) void restart(2)
                else report('WEB_UPDATES_DONE')
            }
            return Promise.resolve(new Response(null,{status:503}))
        }
        return native('/feed/'+rel,options)
    }
    async function durableReceipt() {
        // Observe Godot's real IDBFS transaction. A loaded or throttled browser
        // can take longer than five seconds to reach 120 simulation ticks.
        let observed='no database'
        for (let i=0;i<140;i++) {
            await new Promise(resolve=>setTimeout(resolve,250))
            for (const {name} of await indexedDB.databases()) {
                if (!name) continue
                const db=await new Promise((resolve,reject)=>{
                    const request=indexedDB.open(name)
                    request.onsuccess=()=>resolve(request.result)
                    request.onerror=()=>reject(request.error)
                })
                try {
                    for (const store of db.objectStoreNames) {
                        const keys=await new Promise((resolve,reject)=>{
                            const request=db.transaction(store,'readonly').objectStore(store).getAllKeys()
                            request.onsuccess=()=>resolve(request.result.map(String))
                            request.onerror=()=>reject(request.error)
                        })
                        const current=keys.find(k=>k.endsWith('/current.json'))
                        const marker=keys.find(k=>k.endsWith('/pending.json'))
                        const manifest=keys.some(k=>k.endsWith('/'+feed.release+'/manifest.json'))
                        const entry=marker && await new Promise((resolve,reject)=>{
                            const request=db.transaction(store,'readonly').objectStore(store).get(marker)
                            request.onsuccess=()=>resolve(request.result)
                            request.onerror=()=>reject(request.error)
                        })
                        // An old clear marker from the previous run is not evidence
                        // that this boot passed the 120-tick health window.
                        const fresh=entry && +entry.timestamp>=Math.floor(performance.timeOrigin)
                        const healthy=fresh && new TextDecoder().decode(entry.contents)==='{}'
                        observed='keys='+keys.length+' current='+!!current+' healthy='+!!healthy+' manifest='+manifest
                        if (current && manifest && healthy) return true
                    }
                } finally { db.close() }
            }
        }
        throw Error('IDBFS not committed '+observed)
    }
    async function restart(next) {
        try { await durableReceipt() } catch (e) { await report('WEB_FAILURE '+e.message); return }
        await report('WEB_UPDATE_DURABLE')
        await report('WEB_UPDATE_RESTART')
        sessionStorage.setItem('web-update-pass',String(next))
        location.reload()
    }
    window.probeLog=async message=>{
        // Observe activation synchronously. Sending the log to the test server can
        // finish after the runtime has already issued its next HTTP request.
        const activated=String(message).startsWith('LIN_UPDATE version='+feed.version+' ')
        if (activated) applied=true
        await report(message)
        if (activated && pass===0) await restart(1)
    }
}

if (import.meta.main) {
    const folder=process.argv[2]
    inside('bin/games',folder)
    assert(/\/suites\/web(_2d)?_wasm32$/.test(folder))
    const dir=folder+'/client_probe'
    for (const name of ['index.html','game.pck','lin.wasm','godot.wasm','lin_host.js','godot.js']) {
        const dest=inside(dir,dir+'/'+name)
        fs.mkdirSync(dir,{recursive:true})
        fs.copyFileSync(folder+'/packages/fixed/'+name,dest)
    }
    const feed=updateFixture(folder,dir)
    const messages=await captureChrome(folder,dir,{
        transform:html=>html.replace('<body>','<body><script>('+probe.toString()+')('+JSON.stringify(feed)+')</script>')
            .replace('console.log(text);','window.probeLog(text);'),
        finished:/WEB_UPDATES_DONE/,timeoutMs:135000
    })
    const log=messages.join('\n')
    write(folder+'/updates.log',log+'\n')
    const count=prefix=>messages.filter(s=>s.startsWith(prefix)).length
    assert(!/WEB_FAILURE|ERROR:|MINI_START_FAILED|Failed to save IDB|Already syncing/i.test(log),log)
    assert.equal(count('LIN_GAME_DRAWN '),3,log)
    assert.equal(count('LIN_UPDATE version='+feed.version+' '),3,log)
    assert.equal(count('WEB_UPDATE_GET current.json'),7,log)
    assert.equal(count('WEB_UPDATE_GET updates/'),feed.assets+2,log)
    assert.equal(count('WEB_UPDATE_DURABLE'),2,log)
    assert.equal(count('WEB_UPDATE_RESTART'),2,log)
    for (const segment of log.split('WEB_UPDATE_RESTART').slice(1)) {
        const boot=segment.trim().split('\n')
        const restored=boot.findIndex(line=>line.startsWith('LIN_UPDATE version='+feed.version+' '))
        assert(restored>=0 && restored<boot.indexOf('WEB_UPDATE_GET current.json'),log)
    }
    assert.equal(count('WEB_UPDATES_DONE'),1,log)
    console.log('PASS Chrome WebGL resource update: signed install, two durable IDBFS restarts, offline restore, retry')
}
