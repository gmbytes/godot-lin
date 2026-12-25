import {sdkCompletion} from './completion.mjs'
import {checkIndexedViews} from './views.mjs'
import {base,source,file,recipe,id} from './project.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {root,sdkPrefix,read,slash,spec,exists} from '../../tools/shared/host.mjs'
import {frame,decode} from '../../tools/editor/protocol.mjs'
import {locations,applyChanges,mappedPath} from '../../tools/editor/language.mjs'
import {generatedApi} from '../../tools/editor/godot_completion.mjs'

assert.equal(applyChanges('字😀a\nb',[{range:{start:{line:0,character:3},end:{line:1,character:0}},text:'-'}]),'字😀-b')
assert.equal(mappedPath(['a/bin/games/g/editor/source/first','a/bin/games/g/editor/versions/v0002/other'],{game:'g',version:2}),'a/bin/games/g/editor/versions/v0002/other')
checkIndexedViews(id)
const config = JSON.parse(read(sdkPrefix+'godot_lin.code-workspace'))
const child = spawn(config.settings['lin.executablePath'],['lsp'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit'],
    env:{...process.env,LIN_TOOLCHAIN:'0.0.0'}})
const exit = once(child,'exit')
const benchmark = process.argv[3]==='--bench'
const deadline = setTimeout(()=>{ child.kill(); throw Error('Lin LSP timeout') },benchmark?240000:60000)
const queue = []
let sequence = 0
child.stdout.on('data',decode(message=>{
    const index = queue.findIndex(item=>item.accept(message))
    if (index >= 0) queue.splice(index,1)[0].resolve(message)
}))
function send(method,params,notification=false) {
    const id = notification ? undefined : ++sequence
    const result = new Promise(resolve=>queue.push({resolve,accept:m=>notification ? m.method==='textDocument/publishDiagnostics' && m.params.uri===params.textDocument.uri : m.id===id}))
    child.stdin.write(frame({jsonrpc:'2.0',id,method,params}))
    return result.then(msg=>{assert(!msg.error,JSON.stringify(msg.error)); return notification ? msg.params.diagnostics : msg.result})
}
const notify = (method,params)=>child.stdin.write(frame({jsonrpc:'2.0',method,params}))
const uri = p=>pathToFileURL(p).href.replace(/^file:\/\/\/([A-Z]):/,(_,d)=>'file:///'+d.toLowerCase()+'%3A')
const find = (file,text)=> {
    const pos = file.indexOf(text)
    assert(pos >= 0,text)
    const prefix = file.slice(0,pos+text.length).split('\n')
    return {line:prefix.length-1,character:prefix.at(-1).length}
}
try {
    const info = await send('initialize',{processId:process.pid,rootUri:uri(root),capabilities:{}})
    assert.equal(info.serverInfo.version,spec.lin.version)
    notify('initialized',{})
    console.log('PASS SDK',info.serverInfo)
    const state=base+'/game/state/state.lin'
    const stateText=read(state)
    if (!benchmark && stateText.includes('cfg.Tables')) {
        const doc={uri:uri(path.resolve(state))}
        const issues=await send('textDocument/didOpen',{textDocument:{...doc,text:stateText,version:1,languageId:'lin'}},true)
        assert.deepEqual(issues.filter(d=>d.severity===1).slice(0,3),[])
        const link=await send('textDocument/definition',{textDocument:doc,position:find(stateText,'cfg.Table')})
        const mapped=slash(path.relative(root,fileURLToPath((Array.isArray(link)?link[0]:link).uri)))
        const exported=base+'/bin/config/src/tables.lin'
        assert.equal(mapped,exists(exported)?slash(path.normalize(exported)):sdkPrefix+'framework/host/empty_cfg/src/tables.lin')
        notify('textDocument/didClose',{textDocument:doc})
        console.log('PASS cfg.Tables definition',mapped)
    }
    const textDocument = {uri:uri(source)}
    const diagnostics = await send('textDocument/didOpen',{textDocument:{...textDocument,text:file,version:1,languageId:'lin'}},true)
    assert.deepEqual(diagnostics.filter(d=>d.severity===1).slice(0,3),[])
    console.log('PASS Lin source diagnostics',diagnostics.length)
    const symbol=recipe.hover ?? 'services.Host'
    const hover = await send('textDocument/hover',{textDocument,position:find(file,symbol.slice(0,-1))})
    assert(JSON.stringify(hover).includes(symbol.split('.').at(-1)))
    const definition=recipe.definition ?? 'services.Host'
    const go = await send('textDocument/definition',{textDocument,position:find(file,definition.slice(0,-1))})
    const target = slash(path.relative(root,fileURLToPath((Array.isArray(go)?go[0]:go).uri)))
    assert(target.startsWith(sdkPrefix))
    assert.match(target.slice(sdkPrefix.length),/^framework\/game\/(bootstrap|resources|services|state|ui)\/.*\.lin$/)
    console.log('PASS hover and definition',target)
    if (recipe.gameplay) {
        const link=await send('textDocument/definition',{textDocument,position:find(file,recipe.gameplay.slice(0,-1))})
        const defined=slash(path.relative(root,fileURLToPath((Array.isArray(link)?link[0]:link).uri)))
        assert(defined.startsWith(slash(path.normalize(base+'/game/features/'))) && /\/model(?:_\w+)?\.lin$/.test(defined),defined)
        console.log('PASS gameplay definition',defined)
    }
    const member = recipe.completion ?? 'services.Host'
    const label = member.split('.').at(-1)
    const lookup = await send('textDocument/completion',{textDocument,position:find(file,member.slice(0,-label.length))})
    assert(lookup.some(entry=>entry.label===label),JSON.stringify(lookup.slice(0,4)))
    if (/^godot\.\w+Api\./.test(member)) {
        const mapped=mappedPath(locations().direct.get(slash(path.resolve(source)).toLowerCase()),{game:id})
        const position=find(file,member.slice(0,-label.length))
        // Query the SDK for the type's methods in isolation. The editor below
        // must supply the same signatures for qualified and partial calls.
        const type=member.split('.')[1]
        const probe=file+'\nfun CompletionProbe() { '+type+'.Available() }'
        const actual=await sdkCompletion(mapped,probe,{line:file.split('\n').length,character:('fun CompletionProbe() { '+type+'.').length})
        assert(actual.some(item=>item.label===label),'SDK did not resolve '+type)
        // A silent fallback to the SDK would also return the right list, but miss the index.
        const indexed=generatedApi()(mapped,{text:file},position)
        assert(indexed?.length,'The generated class index did not recognize the active Godot binding')
        assert.deepEqual(indexed,actual)
        assert.deepEqual(lookup,actual)
        const partial=await send('textDocument/completion',{textDocument,position:find(file,member.slice(0,member.length-label.length+2))})
        assert.deepEqual(partial,actual)
        console.log('PASS qualified API completion matches SDK type signatures, including partial names')
    }
    console.log('PASS completion',lookup.length,'entries including',member)
    const change = (version,text)=>send('textDocument/didChange',{textDocument:{...textDocument,version},contentChanges:[{text}]},true)
    const damaged = await change(2,file+'\nfun Broken( {\n')
    assert(damaged.some(d=>d.severity===1))
    const unsaved=file+'\nfun LocalBuffer() -> I64 { 4 }\nfun BufferUse() -> I64 { LocalBuffer() }\n'
    assert(!(await change(3,unsaved)).some(d=>d.severity===1))
    const previous=locations()
    execFileSync('just',['index',id],{cwd:root,windowsHide:true,timeout:25000})
    const partial=locations()
    for(const [dest,from] of previous.inverse) if(!dest.includes('/games/'+id+'/editor/')) assert.equal(partial.inverse.get(dest),from)
    const local=await send('textDocument/definition',{textDocument,position:find(unsaved,'{ LocalBuf')})
    const def=Array.isArray(local)?local[0]:local
    assert.equal(def.uri,textDocument.uri)
    assert.equal(def.range.start.line,file.split('\n').length)
    assert(!(await change(4,file)).some(d=>d.severity===1))
    console.log('PASS refresh preserved unsaved definition and other project mappings')
    if (benchmark) {
        const {measure}=await import('../../tools/editor/measure.mjs')
        const position=find(file,member.slice(0,-label.length))
        await measure(id,'completion',300,async i=>{
            const cursor={...position,character:position.character+(i%label.length)}
            const result=await send('textDocument/completion',{textDocument,position:cursor})
            assert(result.some(entry=>entry.label===label))
        })
        await measure(id,'diagnostics',1000,async i=>{
            // Alternate a broken buffer with a clean one so a stale answer fails.
            const text=file+'\nfun BenchEdit'+i+(i%2?'() {}':'( {')+'\n'
            const result=await change(5+i,text)
            assert.equal(result.some(d=>d.severity===1),i%2===0)
        })
        assert(!(await change(100,file)).some(d=>d.severity===1))
    }
    notify('textDocument/didClose',{textDocument})
    assert.equal(read(source),file)
    const maps = locations()
    const prefix = slash(path.resolve(base)).toLowerCase()+'/'
    const files = [...maps.direct.keys()].filter(key=>key.startsWith(prefix) && !key.startsWith(prefix+sdkPrefix+'framework/'))
    assert(files.some(key=>key.endsWith('/game/bootstrap/main.lin')))
    assert(files.some(key=>key.includes('/game/rules/')))
    for(const key of files) for(const copy of maps.direct.get(key)) assert(slash(copy).includes('/bin/games/'+id+'/editor/'))
    console.log('PASS project-local definitions',files.length,'sources')
    console.log('PASS unsaved edit diagnostics and undo,',maps.inverse.size,'mapped paths')
} finally {
    await send('shutdown',{})
    notify('exit',{})
    child.stdin.end()
    const [code]=await exit
    clearTimeout(deadline)
    assert.equal(code,0)
}
