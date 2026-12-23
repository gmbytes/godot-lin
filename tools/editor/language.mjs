// The Lin SDK resolves files in one source tree. VS Code edits the original files.
// Only translate document locations. Never substitute text, edits or formatting results.
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {exists,inside,json,root,sdkPrefix,slash,spec} from '../shared/host.mjs'
import {generatedApi} from './godot_completion.mjs'
import {frame,decode} from './protocol.mjs'

const config = root+'/bin/editor/projects.json'
const key = file => slash(path.resolve(file)).toLowerCase()
const uri = file => pathToFileURL(file).href
const sdk = root+'/bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64/bin/lin.exe'

export function locations(file=config) {
    const direct = new Map(), inverse = new Map()
    const input = sdkPrefix ? /^(?:game|hot|bin\/config\/src|tests\/host|thirdparty\/godot-lin\/framework)\/.*\.lin$/ : /^(?:games|examples|framework)\/.*\.lin$/
    for (const project of json(file).projects) {
        for (const [original,copy] of project) {
            assert(input.test(original),original)
            assert(/^bin\/games\/[a-z][a-z0-9_]*\/editor\/windows_x86_64\/(?:source|versions)\/.*\.lin$/.test(copy))
            const src = inside(root,root+'/'+original)
            const dest = inside(root+'/bin/games',root+'/'+copy)
            if (!direct.has(key(src))) direct.set(key(src),new Set())
            direct.get(key(src)).add(dest)
            assert(!inverse.has(key(dest)),'Duplicate Lin source mapping')
            inverse.set(key(dest),src)
        }
    }
    return {direct,inverse}
}

function rewrite(value, convert) {
    if (!value || typeof value !== 'object') return
    for (const [k,v] of Object.entries(value)) {
        if (typeof v === 'string' && (k === 'uri' || k === 'targetUri') && v.startsWith('file:')) {
            value[k] = convert(v)
        } else if (k === 'changes' && !Array.isArray(v) && v) {
            value[k] = Object.fromEntries(Object.entries(v).map(([u,edits])=>[convert(u),edits]))
        } else rewrite(v,convert)
    }
}

const selection = root+'/bin/editor/selection.json'
export function mappedPath(paths,context={}) {
    const choices = [...(paths??[])]
    const game=choices.filter(file=>slash(file).includes('/bin/games/'+context.game+'/editor/'))
    const candidates=game.length?game:choices
    const variant='/versions/v'+String(context.version??0).padStart(4,'0')+'/'
    return candidates.find(p=>slash(p).includes(variant)) ?? candidates[0]
}

// Lin sends UTF-16 positions. Keep unsaved buffers alive if a remap requires
// closing one generated path and opening another (e.g. a different rule version).
export function applyChanges(text,changes) {
    const offset=({line,character})=>{
        let start=0
        for(let i=0;i<line;i++) {
            const next=text.indexOf('\n',start)
            if(next<0) return text.length
            start=next+1
        }
        return Math.min(text.length,start+character)
    }
    for(const c of changes) text=c.range ?
        text.slice(0,offset(c.range.start))+c.text+text.slice(offset(c.range.end)) : c.text
    return text
}

function serve() {
    assert(exists(config),'Run just editor before opening godot_lin.code-workspace')
    const stamp=()=>[config,selection].map(p=>fs.statSync(p,{throwIfNoEntry:false})?.mtimeMs).join('/')
    const choice=()=>exists(selection)?json(selection):{}
    let maps=locations(), context=choice(), last=stamp()
    const opened=new Map()
    let api=generatedApi()
    // VS Code may launch this proxy outside Just with a global toolchain override.
    const server=spawn(sdk,['lsp'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit'],
        env:{...process.env,LIN_TOOLCHAIN:'local'}})
    const forward=msg=>server.stdin.write(frame(msg))
    const location=u=>{
        const file=key(fileURLToPath(u))
        const active=mappedPath(maps.direct.get(file),context)
        return active ? uri(active) : u
    }
    const notify=(method,textDocument)=>forward({jsonrpc:'2.0',method,params:{textDocument}})
    function refresh() {
        const next=stamp()
        if(last===next) return
        try {
            const nextContext=choice(), nextMaps=locations()
            const old=[...opened.values()].map(doc=>[doc,location(doc.uri)])
            maps=nextMaps
            context=nextContext
            api=generatedApi()
            last=next
            for(const [doc,prior] of old) {
                const dest=location(doc.uri)
                if(dest===prior) continue
                notify('textDocument/didClose',{uri:prior})
                notify('textDocument/didOpen',{...doc,uri:dest})
            }
        } catch (error) { console.error('Lin index unchanged:',error.message) }
    }
    // Re-read on notifications even if filesystem events are coalesced or lost.
    const watcher=fs.watch(path.dirname(config),{persistent:false},(_,f)=>{
        if(f==='projects.json'||f==='selection.json') refresh()
    })
    server.on('error',error=>{ console.error(error.message);process.exitCode=1;process.stdin.destroy() })
    server.on('exit',code=>{ watcher.close();process.stdin.destroy();process.exitCode=code??1 })
    process.stdin.on('end',()=>{ watcher.close();server.stdin.end() })
    process.stdin.on('data',decode(msg=>{
        refresh()
        const doc=msg.params?.textDocument
        if (doc?.uri?.startsWith('file:')) {
            const src=fileURLToPath(doc.uri), file=key(src)
            const record=opened.get(file)
            if (msg.method==='textDocument/completion' && record && msg.id!==undefined) {
                const result=api(fileURLToPath(location(doc.uri)),record,msg.params.position)
                if (result) {
                    process.stdout.write(frame({jsonrpc:'2.0',id:msg.id,result}))
                    return
                }
            }
            if (msg.method==='textDocument/didOpen') opened.set(file,{...doc})
            if (msg.method==='textDocument/didChange' && record) {
                record.text=applyChanges(record.text,msg.params.contentChanges)
                record.version=doc.version
            }
            if (msg.method==='textDocument/didClose') opened.delete(file)
            if (msg.method==='textDocument/didSave' && exists(src)) {
                for (const dest of maps.direct.get(file) ?? []) {
                    const copy=inside(root+'/bin/games',dest)
                    if (!exists(copy)) continue // a structural refresh is replacing the index
                    assert(fs.statSync(copy).nlink===1,'Unexpected hard link in editor output')
                    fs.copyFileSync(inside(root,src),copy)
                }
            }
        }
        rewrite(msg,location)
        forward(msg)
    }))
    server.stdout.on('data',decode(msg=>{
        rewrite(msg,u=>{
            const original=maps.inverse.get(key(fileURLToPath(u)))
            return original ? opened.get(key(original))?.uri ?? uri(original) : u
        })
        process.stdout.write(frame(msg))
    }))
}

if (import.meta.main) serve()
