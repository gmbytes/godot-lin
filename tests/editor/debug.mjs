import assert from 'node:assert/strict'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {root} from '../../tools/shared/host.mjs'
import {frame,decode} from '../../tools/editor/protocol.mjs'

const child = spawn(process.execPath,['tools/editor/adapter.mjs'],{windowsHide:true,stdio:['pipe','pipe','inherit']})
const exit = once(child,'exit')
const timer = setTimeout(()=>{ child.stdin.end(); throw Error('Debug adapter timeout') },30000)
let sequence=0
const output=[],queue=[],events=[]
child.stdout.on('data',decode(msg=>{
    if (msg.event==='output') { output.push(msg.body.output); return }
    const index=queue.findIndex(r=>r.accept(msg))
    if (index>=0) queue.splice(index,1)[0].resolve(msg)
    else events.push(msg)
}))
function wait(accept) {
    const i=events.findIndex(accept)
    if (i>=0) return Promise.resolve(events.splice(i,1)[0])
    return new Promise(resolve=>queue.push({accept,resolve}))
}
const event=name=>wait(m=>m.event===name).then(m=>m.body)
async function send(command,args={},ok=true) {
    const seq=++sequence
    child.stdin.write(frame({type:'request',seq,command,arguments:args}))
    const msg=await wait(m=>m.request_seq===seq)
    assert.equal(msg.success,ok,msg.message ?? command)
    return msg.body
}
const read=expression=>send('evaluate',{expression}).then(result=>result.result)
try {
    const caps=await send('initialize',{adapterID:'godot-lin',linesStartAt1:true})
    assert(caps.supportsConfigurationDoneRequest)
    await send('launch',{cwd:root,headless:true})
    await event('initialized')
    await send('configurationDone')
    assert.equal((await event('stopped')).reason,'entry')
    const frame0=(await send('stackTrace',{threadId:1})).stackFrames[0]
    assert.equal(frame0.name,'OnTick')
    assert.equal(path.basename(frame0.source.path),'screen.lin')
    const scopes=(await send('scopes',{frameId:1})).scopes
    const vars=(await send('variables',{variablesReference:scopes[0].variablesReference})).variables
    assert(vars.some(v=>v.name==='life' && v.value==='12'))
    assert.equal(await read('Game.coins'),'180')
    assert.equal(await read('Services.ticks'),'0')
    assert(Number(await read('Services.cache_bytes'))>0)
    await send('evaluate',{expression:'Game.coins = 999'},false)
    console.log('PASS Godot debug entry, source, scopes, locals and read-only watches')
    const source=frame0.source
    const result=await send('setBreakpoints',{source,breakpoints:[{line:frame0.line},{line:1}]})
    assert.deepEqual(result.breakpoints.map(b=>b.verified),[true,false])
    await send('continue',{threadId:1})
    assert.equal((await event('stopped')).reason,'breakpoint')
    assert.equal(await read('Services.ticks'),'1')
    await send('setBreakpoints',{source,breakpoints:[]})
    await send('next',{threadId:1})
    assert.equal((await event('stopped')).reason,'step')
    assert.equal(await read('Services.ticks'),'2')
    console.log('PASS OnTick breakpoint and next tick')
    await send('continue',{threadId:1})
    await new Promise(resolve=>setTimeout(resolve,320))
    await send('pause',{threadId:1})
    assert.equal((await event('stopped')).reason,'pause')
    const after=Number(await read('Services.ticks'))
    assert(after>2)
    await send('disconnect')
    assert.equal((await event('exited')).exitCode,0)
    await event('terminated')
    assert.match(output.join(''),/LIN_HANDLES 0/)
    assert.match(output.join(''),/LIN_CONTEXTS 0/)
    assert.doesNotMatch(output.join(''),/ERROR:/)
    console.log('PASS resumed, paused at tick',after,'and exited without live handles')
} catch (e) { console.error(output.slice(-10)); throw e }
finally {
    child.stdin.end()
    await exit
    clearTimeout(timer)
}
