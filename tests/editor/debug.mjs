import {id,cfg,recipe,base,source as origin} from './project.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {root,sdkPrefix,exists} from '../../tools/shared/host.mjs'
import {frame,decode} from '../../tools/editor/protocol.mjs'

const child = spawn(process.execPath,[sdkPrefix+'tools/editor/adapter.mjs'],{windowsHide:true,stdio:['pipe','pipe','inherit']})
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
    const testUI=exists(base+'/tests/host/editor_ui.lin')
    await send('launch',{cwd:root,game:id,headless:true,testUI,testCommand:recipe.command_test?.op})
    await event('initialized')
    await send('configurationDone')
    assert.equal((await event('stopped')).reason,'entry')
    const frame0=(await send('stackTrace',{threadId:1})).stackFrames[0]
    assert.equal(frame0.name,'OnTick')
    assert.equal(path.resolve(frame0.source.path),path.resolve(origin))
    const scopes=(await send('scopes',{frameId:1})).scopes
    const vars=(await send('variables',{variablesReference:scopes[0].variablesReference})).variables
    assert(cfg.debug_view.length>0)
    for (const name of cfg.debug_view) assert(vars.some(v=>v.name===name),name)
    for (const [name,value] of Object.entries(recipe.watch ?? {})) {
        assert.equal(await read('Game.'+name),String(value))
    }
    if (cfg.display) {
        assert(Number(await read('Services.screen.version'))>=1)
        assert(Number(await read('Services.screen.scale'))>0)
        assert.equal(Number(await read('Services.screen.press_layout')),0)
    }
    for (const [key,value] of Object.entries(recipe.inspect ?? {})) assert.equal(await read(key),String(value))
    assert.equal(await read('Services.ticks'),'0')
    assert(Number(await read('Services.cache_bytes'))>0)
    for(const name of ['Performance','Memory','Capacity','Events','Pool']) {
        const scope=scopes.find(v=>v.name===name)
        assert(scope)
        assert((await send('variables',{variablesReference:scope.variablesReference})).variables.length>0)
    }
    assert.equal(await read('Performance.enabled'),'true')
    assert.equal(await read('Capacity.entities.limit'),String(cfg.capacity?.entities??64))
    assert.equal(await read('Memory.cache_bytes'),await read('Services.cache_bytes'))
    assert.equal(await read('Pool.busy'),await read('Services.entities'))
    assert.equal(await read('Events.pending'),await read('Services.pending'))
    assert.match(output.join(''),/LIN_DEBUG_PANELS 4/)
    console.log('PASS four in-game panels, paging and diagnostic scopes')
    await send('evaluate',{expression:'Game.'+cfg.debug_view[0]+' = 999'},false)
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
    const bp=condition=>send('setBreakpoints',{source,breakpoints:[{line:frame0.line,condition}]})
    assert.equal((await bp('Game.invalid()')).breakpoints[0].verified,false)
    assert.equal((await bp('Services.ticks >= 7')).breakpoints[0].verified,true)
    await send('continue',{threadId:1})
    assert.equal((await event('stopped')).reason,'breakpoint')
    assert.equal(await read('Services.ticks'),'7')
    assert.equal(await read('Services.timing_us.enabled'),'true')
    const stages=['game','network','updates']
    if (cfg.display) stages.push('layout')
    for(const name of stages) {
        const metric='Services.timing_us.'+name+'.'
        assert.equal(await read(metric+'count'),'7')
        const values=[]
        for(const key of ['p50','p95','p99','peak']) values.push(Number(await read(metric+key)))
        assert(values.every((v,i)=>v>=0 && (!i || v>=values[i-1])))
    }
    console.log('PASS frame timing windows, monotonic percentiles and high water marks')
    const field=cfg.debug_view[0]
    assert.equal((await bp('Game.'+field+' == '+await read('Game.'+field))).breakpoints[0].verified,true)
    await send('continue',{threadId:1})
    assert.equal((await event('stopped')).reason,'breakpoint')
    assert.equal(await read('Services.ticks'),'8')
    if (recipe.command_test) {
        const {op,expect}=recipe.command_test
        assert.equal((await bp('Services.command == '+op)).breakpoints[0].verified,true)
        await send('continue',{threadId:1})
        assert.equal((await event('stopped')).reason,'breakpoint')
        assert.equal(await read('Services.command'),String(op))
        assert.equal(await read('Services.ticks'),'10')
        for (const [key,value] of Object.entries(expect)) assert.equal(await read('Game.'+key),String(value))
        console.log('PASS game command breakpoint and resulting state',op)
    }
    await send('setBreakpoints',{source,breakpoints:[]})
    console.log('PASS conditional tick and game-state breakpoints, invalid expression refused')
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
    const uiLog=output.filter(line=>line.includes('LIN_EDITOR_UI'))
    if(testUI) {
        assert.equal(uiLog.length,1,'UI regression must finish once before disconnect')
        assert.match(uiLog[0],/^LIN_EDITOR_UI PASS tick=\d+/)
        console.log('PASS editor UI interactions',uiLog[0].trim())
    } else assert.deepEqual(uiLog,[])
    assert.doesNotMatch(output.join(''),/ERROR:/)
    console.log('PASS resumed, paused at tick',after,'and exited without live handles')
} catch (e) { console.error(output.slice(-10)); throw e }
finally {
    child.stdin.end()
    await exit
    clearTimeout(timer)
}
