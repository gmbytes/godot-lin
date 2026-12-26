// VS Code DAP. This adapter can pause and inspect game ticks. It never evaluates code.
import workspace from './extension.cjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {decode,frame} from './protocol.mjs'

let seq=0, child, debug, stopped=false, sourceBreak=false, functionBreak=false, quitting=false
let hostExited=false
const breakpoint=()=>sourceBreak===true || functionBreak===true || sourceBreak || functionBreak
const continuation=()=>breakpoint()===true ? 'next' : breakpoint() ? JSON.stringify(breakpoint()) : 'continue'
function condition(expression) {
    if (!expression?.trim()) return true
    const parsed=/^(Game|Services)\.([A-Za-z_][\w]*)\s*(==|!=|>=|<=|>|<)\s*(-?\d+)$/.exec(expression.trim())
    if(!parsed) return false
    const [,scope,name,cmp,text]=parsed
    const value=Number(text)
    const field=scope==='Services' ? (name==='ticks'?-1:name==='command'?-2:null) : debug.labels.indexOf(name)
    if (field===null || (scope==='Game' && field<0) || field>1023 || value< -2147483648 || value>2147483647) return false
    return {field,op:['==','!=','>','>=','<','<='].indexOf(cmp),value}
}
const scopes=['Game','Services','Pages','Log','Performance','Memory','Capacity','Events','Pool']
const objects = new Map()
const write = msg=>process.stdout.write(frame({seq:++seq,...msg}))
const event = (event,body={})=>write({type:'event',event,body})
const output = (text,category='console')=>event('output',{output:text+'\n',category})
const get = file=>JSON.parse(fs.readFileSync(file,'utf8'))
const source = file=>({name:path.basename(file),path:file})
const reply = (r,body={},error)=>write({type:'response',request_seq:r.seq,command:r.command,success:!error,message:error,body})
function project(args) {
    const root = path.resolve(args.cwd)
    const id = args.game ?? get(root+'/bin/editor/debug.json').game
    assert(/^[a-z][a-z0-9_]{0,47}$/.test(id),'Invalid game id')
    const manifest = workspace.projects(root).get(id)
    assert(manifest,'Unknown or ambiguous game')
    const game = path.dirname(manifest)
    const op=args.headless===true ? args.testCommand??0 : 0
    assert(Number.isSafeInteger(op) && op>=0 && op<=2147483647,'Invalid debug replay command')
    const dir = path.join(root,'bin/games',id,'debug/frames/windows_x86_64/project')
    const version = get(path.join(root,workspace.sdkPrefix(root),'plugins/third-party/dependencies.json')).godot.version
    assert(/^\d+\.\d+(?:\.\d+)?-stable$/.test(version))
    const engine = path.join(root,'bin/deps/godot','Godot_v'+version+'_win64_console.exe')
    assert(fs.existsSync(dir+'/project.godot') && fs.existsSync(dir+'/.godot') && fs.existsSync(engine),'Run just debug '+id+' before starting the debugger')
    for (const file of [dir+'/.godot',engine]) assert.equal(fs.realpathSync.native(file).toLowerCase(),path.resolve(file).toLowerCase(),'Unexpected link in debug build')
    const folder = path.join(game,'game')
    const mapping=get(path.join(dir,'..','source_map.json'))
    for (const [compiled,source] of mapping) {
        if (!/^src\/[^/]+\.lin$/.test(compiled)) continue
        const file=path.resolve(root,source)
        if (!file.startsWith(folder+path.sep)) continue
        assert.equal(fs.realpathSync.native(file).toLowerCase(),file.toLowerCase(),'Unexpected link in source map')
        const line = fs.readFileSync(file,'utf8').split('\n').findIndex(l=>/^\s*fun\s+OnTick\s*\(/.test(l))+1
        if (line>0) return {root,id,file,line,dir,engine,op,testUI:args.headless===true && args.testUI===true,control:dir+'/.godot/lin_control',
            labels:get(game+'/game.json').debug_view ?? [],headless:args.headless===true,entry:args.stopOnEntry!==false}
    }
    throw Error('Cannot locate OnTick in '+folder)
}

function command(action) {
    assert(child && child.exitCode===null,'No running game')
    const tmp = debug.control+'.'+process.pid
    fs.writeFileSync(tmp,action,{flag:'wx'})
    fs.renameSync(tmp,debug.control)
}
function handleLine(line) {
    if (line==='LIN_EXIT') hostExited=true
    if (!line.startsWith('LIN_DEBUG ')) return output(line,'stdout')
    let snapshot
    try { snapshot = JSON.parse(line.substring(10)) }
    catch { output('Invalid Lin debug snapshot','stderr'); return shutdown() }
    if (snapshot.reason==='entry' && !debug.entry && breakpoint()!==true) { command(continuation()); return }
    const {view=[],log=[],pages={},reason,...services} = snapshot
    const values = Object.fromEntries(view.map((v,i)=>[debug.labels[i] ?? '['+i+']',v]))
    objects.clear()
    const tables=[values,services,pages,log,services.timing_us,services.memory,services.capacity,services.events,services.pool]
    for (const [i,v] of tables.entries()) objects.set(i+1,v)
    stopped=true
    event('stopped',{threadId:1,reason:breakpoint() && reason!=='pause'?'breakpoint':reason,allThreadsStopped:true})
}
function start() {
    assert(debug && !child,'Invalid debug launch')
    const args = ['--path',debug.dir]
    if (debug.headless) args.unshift('--headless')
    if (fs.existsSync(debug.control)) fs.unlinkSync(debug.control)
    child=spawn(debug.engine,args,{cwd:debug.root,stdio:['ignore','pipe','pipe'],windowsHide:true,
        env:{...process.env,LIN_DEBUG_TEST_COMMAND:String(debug.op),LIN_DEBUG_TEST_PANELS:debug.headless?'1':'0',
            LIN_DEBUG_TEST_UI:debug.testUI?'1':'0',APPDATA:path.join(debug.root,'bin/editor/appdata',debug.id)}})
    createInterface({input:child.stdout}).on('line',handleLine)
    createInterface({input:child.stderr}).on('line',line=>output(line,'stderr'))
    child.on('error',e=>output(e.message,'stderr'))
    child.on('close',code=>{
        event('exited',{exitCode:code ?? 1})
        event('terminated')
        process.stdin.destroy()
    })
}
function shutdown() {
    if (quitting) return
    quitting=true
    if (!child || child.exitCode!==null) { process.stdin.destroy(); return }
    try { command('exit') } catch { child.kill(); return }
    // LIN_EXIT confirms host teardown, not process termination. Godot can take
    // five seconds to finish cleanup on Windows. Keep the original deadline
    // for a stuck host and extend it only once for an acknowledged exit.
    const killIfRunning=()=>{ if(child.exitCode===null && child.signalCode===null) child.kill() }
    setTimeout(()=>{
        if (child.exitCode!==null || child.signalCode!==null) return
        if (hostExited) setTimeout(killIfRunning,4000).unref()
        else killIfRunning()
    },4000).unref()
}
function describe(name,value) {
    const nested = value!==null && typeof value==='object'
    const variablesReference = nested ? objects.size+1 : 0
    if (nested) objects.set(variablesReference,value)
    return {name,variablesReference,type:Array.isArray(value)?'array':typeof value,
        value:nested ? (Array.isArray(value)?'Array':'Object')+'('+Object.keys(value).length+')' : JSON.stringify(value)}
}
function request(r) {
    const a=r.arguments ?? {}
    switch(r.command) {
        case 'initialize':
            return reply(r,{supportsConfigurationDoneRequest:true,supportsTerminateRequest:true,
                supportsEvaluateForHovers:true,supportsFunctionBreakpoints:true,supportsConditionalBreakpoints:true})
        case 'launch':
            debug=project(a)
            reply(r)
            return event('initialized')
        case 'configurationDone':
            start()
            return reply(r)
        case 'setBreakpoints': case 'setFunctionBreakpoints': {
            const match = a.source?.path && path.resolve(a.source.path).toLowerCase()===debug.file.toLowerCase()
            let filter=false
            const result=(a.breakpoints ?? []).map(bp=>{
                const ok = r.command==='setFunctionBreakpoints' ? bp.name==='OnTick' :
                    match && (bp.line===debug.line || bp.line===debug.line+1)
                if (!ok || filter) return {verified:false,message:'Use one breakpoint at the OnTick entry.'}
                filter=condition(bp.condition)
                return filter ? {verified:true,line:debug.line,source:source(debug.file)}
                    : {verified:false,message:'Compare Game.<field>, Services.ticks or Services.command to an integer.'}
            })
            if (match) sourceBreak=filter
            if (r.command==='setFunctionBreakpoints') functionBreak=filter
            if ((match || r.command==='setFunctionBreakpoints') && child && !stopped) command(continuation())
            return reply(r,{breakpoints:result})
        }
        case 'threads': return reply(r,{threads:[{id:1,name:'Godot · Lin'}]})
        case 'stackTrace': return reply(r,{stackFrames:stopped?[{id:1,name:'OnTick',source:source(debug.file),line:debug.line,column:1}]:[],totalFrames:stopped?1:0})
        case 'scopes': return reply(r,{scopes:scopes.map((name,i)=>({name,variablesReference:i+1,expensive:false}))})
        case 'variables': return reply(r,{variables:Object.entries(objects.get(a.variablesReference)??{}).map(([k,v])=>describe(k,v))})
        case 'evaluate': {
            const [scope,...parts]=a.expression.trim().split('.')
            const index=scopes.findIndex(name=>name.toLowerCase()===scope.toLowerCase())+1
            let v = objects.get(index)
            for(const p of parts) v = v!=null && Object.hasOwn(v,p)?v[p]:undefined
            assert(stopped && v!==undefined,'Use a read-only path under '+scopes.join(', '))
            const data=describe(a.expression,v)
            return reply(r,{result:data.value,variablesReference:data.variablesReference,type:data.type})
        }
        case 'next': case 'stepIn': case 'stepOut': case 'continue':
            assert(stopped,'Game is already running')
            command(r.command==='continue' ? continuation() : 'next')
            stopped=false
            objects.clear()
            reply(r,{allThreadsContinued:true})
            return event('continued',{threadId:1,allThreadsContinued:true})
        case 'pause': command('pause'); return reply(r)
        case 'disconnect': case 'terminate': reply(r); return shutdown()
        default: return reply(r,{},'Unsupported request '+r.command)
    }
}
process.stdin.on('data',decode(r=>{ try { request(r) } catch(e) { reply(r,{},e.message) } }))
process.stdin.on('end',shutdown)
