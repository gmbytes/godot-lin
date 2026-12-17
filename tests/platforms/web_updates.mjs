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
        if (pass===1) {
            if (!applied || rel!=='current.json') report('WEB_FAILURE checked network before offline restore')
            if (++pulls===3) report('WEB_UPDATES_DONE')
            return Promise.resolve(new Response(null,{status:503}))
        }
        return native('/feed/'+rel,options)
    }
    window.probeLog=async message=>{
        await report(message)
        if (String(message).startsWith('LIN_UPDATE version='+feed.version+' ')) {
            applied=true
            if (pass===0) {
                // A restart before the 120-tick health check must quarantine the release.
                // Allow time for the marker removal to be flushed by Godot to IndexedDB.
                await new Promise(resolve=>setTimeout(resolve,5200))
                await report('WEB_UPDATE_RESTART')
                sessionStorage.setItem('web-update-pass','1')
                location.reload()
            }
        }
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
        finished:/WEB_UPDATES_DONE/
    })
    const log=messages.join('\n')
    write(folder+'/updates.log',log+'\n')
    const count=prefix=>messages.filter(s=>s.startsWith(prefix)).length
    assert(!/WEB_FAILURE|ERROR:|MINI_START_FAILED/.test(log),log)
    assert.equal(count('LIN_GAME_DRAWN '),2,log)
    assert.equal(count('LIN_UPDATE version='+feed.version+' '),2,log)
    assert.equal(count('WEB_UPDATE_GET current.json'),4,log)
    assert.equal(count('WEB_UPDATE_GET updates/'),feed.assets+2,log)
    assert.equal(count('WEB_UPDATE_RESTART'),1,log)
    assert.equal(count('WEB_UPDATES_DONE'),1,log)
    console.log('PASS Chrome WebGL resource update: signed install, IDBFS restart, offline restore, retry')
}
