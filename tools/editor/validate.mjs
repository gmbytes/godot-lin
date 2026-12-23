// Validate authored literals, never generated folders. Dynamic keys are checked
// by the signed catalog at runtime. Optional translations may supply a fallback.
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
import {sdkPrefix,gameDirectory,read,files,inside,slash} from '../shared/host.mjs'
import {generated,gameInputs} from './preview.mjs'

export function projectFiles(folder) {
    const dir=gameDirectory(folder)
    const records=new Map([['game.json',read(inside(dir,dir+'/game.json'))]])
    for (const section of gameInputs) {
        for (const [file,src] of files(inside(dir,dir+'/'+section),n=>generated(section+'/'+n))) {
            const k=section+'/'+file
            records.set(k,/\.(lin|godot|tscn|tres|json)$/.test(file)?read(src):'')
        }
    }
    return records
}

export function validate(records) {
    const issues=[]
    const error=(file,line,text)=>issues.push({file,line,text})
    function parse(name) {
        try { return JSON.parse(records.get(name)) }
        catch (e) { error(name,Number(e.message.match(/line (\d+)/)?.[1]||1),'Invalid JSON: '+e.message);return null }
    }
    const cfg=parse('game.json')
    if (!cfg) return issues
    const assets=new Set(),locales=new Map()
    for (const file of records.keys()) {
        if (!file.startsWith('resources/') || path.basename(file).startsWith('.')) continue
        const key=file.slice(10).replace(/\.[^.]+$/,'')
        if (assets.has(key)) error(file,1,'Duplicate resource ID '+key)
        assets.add(key)
        if (key.startsWith('config/') && file.endsWith('.json')) {
            const count=issues.length
            const data=parse(file)
            if (issues.length===count && (!data || typeof data!=='object' || Array.isArray(data)))
                error(file,1,'Expected a JSON configuration object')
        }
        if (key.startsWith('localization/') && file.endsWith('.json')) {
            const table=parse(file)
            if (!table || Array.isArray(table) || typeof table!=='object' || Object.values(table).some(v=>typeof v!=='string')) {
                error(file,1,'Expected a translation table with string values')
                continue
            }
            locales.set(file,table)
        }
    }
    if (!Array.isArray(cfg.profiles)) { error('game.json',1,'Expected profiles array'); return issues }
    for (const p of cfg.profiles) {
        if (!p || !assets.has('config/'+p.data)) error('game.json',1,'Missing profile config/'+p?.data)
    }
    const deps=cfg.asset_dependencies || {}
    const seen=new Set(), visiting=new Set()
    function visit(key) {
        if (seen.has(key)) return
        if (visiting.has(key)) return error('game.json',1,'Cyclic asset dependency '+key)
        if (!assets.has(key)) return error('game.json',1,'Unknown resource '+key)
        visiting.add(key)
        if (Object.hasOwn(deps,key)) {
            if (!Array.isArray(deps[key])) error('game.json',1,'Expected dependency list for '+key)
            else for(const child of deps[key]) visit(child)
        }
        visiting.delete(key)
        seen.add(key)
    }
    for (const id of Object.keys(deps)) visit(id)
    for (const [file,code] of records) {
        const lin=file.endsWith('.lin')
        if (!lin && !/\.(tscn|tres|godot)$/.test(file)) continue
        if (file.endsWith('/smoke.lin')) continue // May deliberately request missing assets.
        for(const [i,text] of code.split('\n').entries()) {
            if (/^\s*(?:\/\/|;)/.test(text)) continue
            const line=i+1
            const refs=lin?/(\b(?:godot\.Load|services\.RentScene))\(\s*"res:\/\/([^"]+)"/g:/\b(path|run\/main_scene)\s*=\s*"res:\/\/([^"]+)"/g
            for (const [,tag,key] of text.matchAll(refs)) {
                if (!key.startsWith('addons/godot_lin/ui/') && !records.has('godot/'+key))
                    error(file,line,tag+' refers to missing or incorrectly cased res://'+key)
            }
            if (!lin) continue
            for (const [,method,id] of text.matchAll(/\bservices\.(Language|Asset|PlaySound)\(\s*(?:godot\.Str\(\s*)?"([^"]+)"\s*(?=[),])/g)) {
                const key=({Language:'localization/',PlaySound:'audio/'})[method] ?? ''
                if (!assets.has(key+id)) error(file,line,'Unknown resource '+key+id)
            }
            for (const [,key] of text.matchAll(/\bservices\.Text\(\s*"([^"]+)"\s*,\s*""\s*\)/g)) {
                if (!locales.size) error(file,line,'No translation for '+key)
                for (const [locale,values] of locales) {
                    if(!Object.hasOwn(values,key)) error(file,line,'Missing key '+key+' in '+locale)
                }
            }
        }
    }
    return issues
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
    const folder=slash(process.argv[2]||'')
    assert((sdkPrefix && folder==='.') || /^(?:(games|examples)\/[a-z][a-z0-9_]*|bin\/games\/tmp_\d+\/(?:blank|external))$/.test(folder))
    const errors=validate(projectFiles(folder))
    for(const {file,line,text} of errors) console.error(`${folder}/${file}:${line}: error: ${text}`)
    if (errors.length) process.exitCode=1
    else console.log('PASS scene, resource and language references '+folder)
}
