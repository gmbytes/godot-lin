// Only generated, fully-qualified static API members can bypass semantic analysis.
// Values, aliases, other packages and ambiguous buffers use the real Lin server.
import fs from 'node:fs'
import {inside,read,root,slash} from '../shared/host.mjs'

export function receiver(text,pos) {
    if (typeof text!=='string' || !Number.isSafeInteger(pos?.line) || !Number.isSafeInteger(pos?.character) ||
        pos.line<0 || pos.character<0) return
    const lines=text.split('\n')
    const current=lines[pos.line]
    if (current===undefined || pos.character>current.length) return
    const before=current.slice(0,pos.character)
    const match=/(?:^|[\s=(:,\[{!])godot\.([A-Za-z_]\w*Api)\.(\w*)$/.exec(before)
    if (!match || /\/\/|["'\x60]/.test(before)) return
    // Prefer a conservative fallback over offering methods for a local named godot.
    if (!/^import[ \t]+godot[ \t]*\r?$/m.test(text) ||
        /\/\*|"""|\x60|\b(?:let|var|const|fun|struct|def)\s+godot\b|\bgodot\s*:/.test(text)) return
    return {name:match[1],prefix:match[2]}
}

export function collectMethods(code) {
    const result=new Map()
    if (!code.startsWith('//! Generated from Godot ')) return result
    let current
    for (const line of code.split(/\r?\n/)) {
        const start=/^def (\w+Api) \{$/.exec(line)
        if (start) {
            current=[]
            result.set(start[1],current)
            continue
        }
        if (!current) continue
        if (line==='}') { current=undefined; continue }
        if (!line.startsWith('    pub fun ')) continue
        const method=/^    pub fun ((\w+)\([^{}]*\) -> [^{]+?) \{/.exec(line)
        if (!method) return new Map()
        current.push({label:method[2],kind:2,detail:'pub fun '+method[1]})
    }
    return result
}

export function generatedApi() {
    const cache=new Map()
    return (generated,doc,pos)=>{
        const hit=receiver(doc?.text,pos)
        if (!hit) return
        const source=/^(.*\/bin\/games\/[a-z0-9_]+\/editor\/windows_x86_64\/source)\/src\//i.exec(slash(generated))
        if (!source) return
        try {
            const file=inside(root+'/bin/games',source[1]+'/godot/src/classes.lin')
            const st=fs.statSync(file)
            let index=cache.get(file)
            if (!index || index.mtime!==st.mtimeMs || index.size!==st.size) {
                index={mtime:st.mtimeMs,size:st.size,classes:collectMethods(read(file))}
                cache.set(file,index)
            }
            const methods=index.classes.get(hit.name)
            if (!methods?.length) return
            // Lin 0.12 supplies the complete method set even after a partial name.
            // Filtering is the editor's responsibility.
            return methods
        } catch { /* a structural update may be replacing the editor tree */ }
    }
}
