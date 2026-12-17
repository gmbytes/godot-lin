import assert from 'node:assert/strict'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {root,read,slash,spec} from '../../tools/shared/host.mjs'
import {frame,decode} from '../../tools/editor/protocol.mjs'
import {locations} from '../../tools/editor/language.mjs'

const config = JSON.parse(read('godot_lin.code-workspace'))
const child = spawn(config.settings['lin.executablePath'],['lsp'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit']})
const exit = once(child,'exit')
const deadline = setTimeout(()=>{ child.kill(); throw Error('Lin LSP timeout') },60000)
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
    const source = 'examples/tower/fixed/game_bootstrap/screen.lin'
    const file = read(source)
    const textDocument = {uri:uri(source)}
    const diagnostics = await send('textDocument/didOpen',{textDocument:{...textDocument,text:file,version:1,languageId:'lin'}},true)
    assert.deepEqual(diagnostics.filter(d=>d.severity===1).slice(0,3),[])
    console.log('PASS Lin source diagnostics',diagnostics.length)
    const hover = await send('textDocument/hover',{textDocument,position:find(file,'rules.TouchRa')})
    assert.match(JSON.stringify(hover),/TouchRadius/)
    const go = await send('textDocument/definition',{textDocument,position:find(file,'services.Hos')})
    const target = slash(path.relative(root,fileURLToPath((Array.isArray(go)?go[0]:go).uri)))
    assert.match(target,/^framework\/fixed\/.*\.lin$/)
    console.log('PASS hover and definition',target)
    const lookup = await send('textDocument/completion',{textDocument,position:find(file,'godot.ImageApi.')})
    assert(lookup.some(entry=>entry.label==='SavePng'),JSON.stringify(lookup.slice(0,4)))
    console.log('PASS completion',lookup.length,'entries including ImageApi.SavePng')
    const change = (version,text)=>send('textDocument/didChange',{textDocument:{...textDocument,version},contentChanges:[{text}]},true)
    const damaged = await change(2,file+'\nfun Broken( {\n')
    assert(damaged.some(d=>d.severity===1))
    assert(!(await change(3,file)).some(d=>d.severity===1))
    notify('textDocument/didClose',{textDocument})
    assert.equal(read(source),file)
    const maps = locations()
    assert([...maps.direct.keys()].some(key=>key.endsWith('/hot/game_battle/v0002.lin')))
    console.log('PASS unsaved edit diagnostics and undo,',maps.inverse.size,'mapped paths')
} finally {
    await send('shutdown',{})
    notify('exit',{})
    child.stdin.end()
    const [code]=await exit
    clearTimeout(deadline)
    assert.equal(code,0)
}
