import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {sdkPrefix,gameOutput,json,save,write,read,exists,digest,inside,temporary} from '../../tools/shared/host.mjs'

const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const folder = (id,platform) => gameOutput(id)+'/'+platform.replace('-','_')+'_wasm32'
const types = {'.html':'text/html; charset=UTF-8','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'}

async function serve(dir, port, message, transform, snapshot) {
    assert(exists(dir+'/index.html') && exists(dir+'/godot.wasm') && exists(dir+'/lin.wasm') &&
        (exists(dir+'/game.pck') || exists(dir+'/godot.zip')), 'Missing Web output: '+dir)
    const server = http.createServer(async (req,res)=>{
        try {
            if (snapshot && req.method === 'POST' && /^\/__snapshot\/[a-z0-9_]{1,48}$/.test(req.url)) {
                const chunks=[]
                let length=0
                for await (const chunk of req) {
                    length+=chunk.length
                    if (length>8388608) throw Error('Test frame too large')
                    chunks.push(chunk)
                }
                const png=Buffer.concat(chunks)
                assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
                snapshot(req.url.split('/').at(-1),png)
                res.writeHead(204).end()
                return
            }
            if (req.method === 'POST' && req.url === '/__test' && message) {
                let body = ''
                for await (const chunk of req) {
                    body += chunk
                    if (body.length > 16384) throw Error('Test result too large')
                }
                res.writeHead(204).end()
                message(body)
                return
            }
            assert(req.method === 'GET')
            const url = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname)
            const file = inside(dir,path.join(dir,url === '/'?'index.html':url))
            assert(fs.statSync(file).isFile())
            const data = transform && file.endsWith('index.html') ? Buffer.from(transform(read(file))) : fs.readFileSync(file)
            res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream','Content-Length':data.length}).end(data)
        } catch { res.writeHead(404).end() }
    })
    server.listen(port,'127.0.0.1')
    await once(server,'listening')
    return {server,url:'http://127.0.0.1:'+server.address().port+'/'}
}

export async function captureChrome(base,dir,{transform,query='',finished,timeoutMs=55000,snapshot,spatial=false}) {
    const messages = []
    const {promise,resolve} = Promise.withResolvers()
    let complete=false, captured=!spatial
    const {server,url} = await serve(dir,0,msg=>{
        messages.push(msg)
        if (finished.test(msg)) complete=true
        if ((complete && captured) || /WEB_FAILURE|ERROR:|verification failed|init failed|_RESULT FAIL/.test(msg)) resolve()
    },transform,spatial?(name,png)=>{
        snapshot(name,png)
        if (name==='stage_3d') captured=true
        if (complete && captured) resolve()
    }:snapshot)
    const temp = temporary(base,'chrome_')
    const canvas=read(dir+'/index.html').match(/<canvas\b[^>]*\bwidth="(\d+)"\s+height="(\d+)"/)
    const portrait=canvas && Number(canvas[2])>Number(canvas[1])
    const proc = spawn(chrome,['--headless','--no-first-run','--no-default-browser-check',
        ...(portrait?['--window-size=540,1030']:spatial?['--window-size=1440,900']:[]),
        '--user-data-dir='+path.resolve(temp.dir),'--enable-logging=stderr',url+query],
        {stdio:['ignore','ignore','pipe'],windowsHide:true})
    let diagnostics = ''
    proc.stderr.on('data',chunk => { diagnostics = (diagnostics+chunk).slice(-4000) })
    const ended = once(proc,'exit')
    const timeout = setTimeout(resolve,timeoutMs,'timeout')
    try {
        const reason = await Promise.race([ended,promise])
        if (reason==='timeout') {
            write(base+'/chrome_timeout.log',messages.join('\n')+'\n'+diagnostics)
            throw Error('Chrome timed out after '+timeoutMs+' ms waiting for '+finished+'\n'+messages.slice(-12).join('\n'))
        }
        await delay(650)
    } finally {
        clearTimeout(timeout)
        if (proc.pid && proc.exitCode === null) { proc.kill(); await ended }
        server.closeAllConnections()
        server.close()
        try { temp.close() } catch { console.warn('Chrome profile in use:',temp.dir) }
    }
    assert(messages.length, 'No result from Chrome\n'+diagnostics)
    return messages
}

export async function browser(id,src,base,dir,benchmark,spatial=false) {
    const script = src+'/tests/browser.json'
    const actions = exists(script) ? json(script) : []
    const transform = html => html.replace('<body>','<body><script>window.benchActions='+
        JSON.stringify(actions).replaceAll('</','<\\/')+';'+read(sdkPrefix+'tests/platforms/browser_timing.js')+'</script>')
        .replace('console.log(text);','window.markStartup(text);console.log(text);')
    let frame
    const capture3d = html => html.replace('<script src="godot.js">',()=>
        '<script>'+read(sdkPrefix+'tests/platforms/binding_scene.js')+'</script><script src="godot.js">')
        .replace('console.log(text);','window.observeStage(text); console.log(text);')
    const messages = await captureChrome(base,dir,{
        transform:benchmark?transform:spatial?capture3d:null, query:benchmark?'':'?smoke=1',
        finished:benchmark?/LIN_GAME_DRAWN/:/_RESULT /,
        spatial,snapshot:spatial?(name,png)=>{ if (name==='stage_3d') frame=png }:undefined
    })
    if (benchmark) {
        assert(messages[0]?.includes('LIN_GAME_DRAWN'),messages.slice(-2).join('\n'))
        const sample = JSON.parse(messages[0])
        for (const step of actions) assert(sample.inputs?.some(i=>i.msg.includes(step.expect)),step.expect)
        return sample
    }
    const log = messages.join('\n')
    write(base+'/web_test.log',log+'\n')
    assert(log.includes('LIN_GAME_READY game='+id+' target=wasm32-none mode=preset') &&
        log.includes('_RESULT PASS') && log.includes('code=false') &&
        !/ERROR:|CHECK_FAILED|TypeError:|ReferenceError:|WEB_FAILURE|Failed to create PositionWorklet/.test(log), log)
    if (spatial) {
        assert(frame && log.includes('BINDING_3D passed'), 'Missing rendered 3D scene\n'+log)
        write('bin/reports/bindings/stage_3d.png',frame)
        console.log('PASS WebGL scene capture bin/reports/bindings/stage_3d.png')
    }
    console.log(messages.find(m=>m.includes('_RESULT PASS')))
}

async function bench(id,src,platform,count) {
    const platforms = platform === 'compare'?['web','web-2d','wechat']:[platform]
    const samples = new Map(platforms.map(p=>[p,[]]))
    const hashes = new Set()
    for (let i=0;i<count;i++) for (const key of platforms) {
        const base = folder(id,key)
        const dir = base+(key === 'wechat'?'/client_probe':'/packages/fixed')
        const sample = await browser(id,src,base,dir,true)
        sample.godot_ms = +sample.msg.match(/time_ms=(\d+)/)[1]
        sample.lin_sha256 = digest(dir+'/lin.wasm')
        hashes.add(sample.lin_sha256)
        samples.get(key).push(sample)
        console.log(key,i+1,sample.navigated_ms,'ms')
    }
    assert.equal(hashes.size,1,'Mismatched Lin WASM')
    for (const [key,group] of samples) {
        const sorted = group.map(s=>s.navigated_ms).sort((a,b)=>a-b)
        const median_ms = (sorted[(count-1)>>1]+sorted[count>>1])/2
        save(folder(id,key)+'/startup.json',{game:id,browser:path.basename(chrome),platform:key,samples:group,median_ms})
        console.log(key,median_ms,'ms median')
    }
}
if (import.meta.main) {
    const [cmd,id,src,platform,n] = process.argv.slice(2)
    const base = cmd === 'fixture' ? inside('bin/games',n) : folder(id,platform)
    const dir = base+'/packages/fixed'
    if (cmd === 'bench') await bench(id,src,platform,Number(n))
    else if (cmd === 'preview') console.log((await serve('bin/dist/'+id+'_'+path.basename(base),Number(n))).url,'Ctrl+C 停止服务')
    else await browser(id,src,base,dir,false,cmd==='fixture' && id==='binding_check' && platform==='web')
}
