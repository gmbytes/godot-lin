// Compare the accelerator with an independent Lin language server on the exact
// generated tree. Method names alone are insufficient for editor signatures.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {root,spec} from '../../tools/shared/host.mjs'
import {frame,decode} from '../../tools/editor/protocol.mjs'

export async function sdkCompletion(generated,text,position) {
    const server=spawn(root+'/bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64/bin/lin.exe',
        ['lsp'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit']})
    const closed=once(server,'close')
    const deadline=setTimeout(()=>server.kill(),20000)
    const write=(id,method,params)=>server.stdin.write(frame({jsonrpc:'2.0',id,method,params}))
    const textDocument={uri:pathToFileURL(generated).href}
    let result,error
    server.stdout.on('data',decode(m=>{
        if (m.error) { error=m.error; server.kill(); return }
        if (m.id===1) {
            write(undefined,'initialized',{})
            write(undefined,'textDocument/didOpen',{textDocument:{...textDocument,text,languageId:'lin',version:1}})
            write(2,'textDocument/completion',{textDocument,position})
        } else if (m.id===2) {
            result=m.result
            write(3,'shutdown',{})
        } else if (m.id===3) { write(undefined,'exit',{}); server.stdin.end() }
    }))
    write(1,'initialize',{processId:process.pid,rootUri:pathToFileURL(root).href,capabilities:{}})
    try {
        const [code]=await closed
        assert.equal(code,0,JSON.stringify(error))
        assert(Array.isArray(result))
        return result
    } finally { clearTimeout(deadline) }
}
