// The Lin SDK resolves files in one source tree. VS Code edits the original files.
// Only translate document locations. Never substitute text, edits or formatting results.
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {exists,inside,json,root,slash,spec} from '../shared/host.mjs'
import {frame,decode} from './protocol.mjs'

const config = root+'/bin/editor/projects.json'
const key = file => slash(path.resolve(file)).toLowerCase()
const uri = file => pathToFileURL(file).href
const sdk = root+'/bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64/bin/lin.exe'

export function locations(file=config) {
    const direct = new Map(), inverse = new Map()
    for (const project of json(file).projects) {
        for (const [original,copy] of project) {
            assert(/^(?:games|examples|framework)\/.*\.lin$/.test(original))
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

function serve() {
    assert(exists(config),'Run just editor before opening godot_lin.code-workspace')
    let maps = locations(), stamp = fs.statSync(config).mtimeMs
    const opened = new Map()
    const server = spawn(sdk,['lsp'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit']})
    server.on('error',error=>{ console.error(error.message); process.exitCode=1; process.stdin.destroy() })
    server.on('exit',code=>{ process.stdin.destroy(); process.exitCode=code ?? 1 })
    process.stdin.on('end',()=>server.stdin.end())
    process.stdin.on('data',decode(msg=>{
        const next = fs.statSync(config).mtimeMs
        if (stamp !== next) { maps = locations(); stamp = next }
        const doc = msg.params?.textDocument?.uri
        if (doc?.startsWith('file:')) {
            const src = fileURLToPath(doc)
            opened.set(key(src),doc)
            // Keep all game/patch copies of shared files in sync on save.
            if (msg.method === 'textDocument/didSave') {
                for (const dest of maps.direct.get(key(src)) ?? []) {
                    const copy = inside(root+'/bin/games',dest)
                    assert(fs.statSync(copy).nlink === 1,'Unexpected hard link in editor output')
                    fs.copyFileSync(inside(root,src),copy)
                }
            }
        }
        rewrite(msg,u=>{
            const first = maps.direct.get(key(fileURLToPath(u)))?.values().next().value
            return first ? uri(first) : u
        })
        server.stdin.write(frame(msg))
    }))
    server.stdout.on('data',decode(msg=>{
        rewrite(msg,u=>{
            const original = maps.inverse.get(key(fileURLToPath(u)))
            return original ? opened.get(key(original)) ?? uri(original) : u
        })
        process.stdout.write(frame(msg))
    }))
}

if (import.meta.main) serve()
