// A single writer stages candidate releases. Only a current, complete result may
// replace the pointer visible to the game. The runtime still verifies every byte.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {root,inside,files,slash,json,write,sha,digest} from '../shared/host.mjs'

export const generated = name => /(^|\/)(\.lin|\.godot|\.git)(\/|$)|^godot\/(framework|packages|addons\/godot_lin)(\/|$)|^godot\/export_(credentials|presets)\.cfg$|\.(uid|import|tmp|swp)$/.test(name)

// Keep the preview hash and file watchers on the same runtime inputs.
// The host is compiled into the game. Platform export files do not enter live preview.
export const previewRoots=['framework','plugins/godot-lin-binding/src']
export function ignorePreviewInput(dir,name) {
    return generated(name) || dir==='framework' && /^platforms(?:\/|$)/.test(name)
}

export function inputs(game) {
    inside(root,game)
    const fixed=createHash('sha256'), hot=createHash('sha256'), data=createHash('sha256')
    const source=[]
    const settings=json(game+'/game.json')
    const {profiles,...other}=settings
    fixed.update(JSON.stringify(other))
    hot.update(JSON.stringify(profiles))
    const config=new Map()
    source.push(['game.json',game+'/game.json'])
    const views=inside(game,game+'/ui.json')
    if(fs.existsSync(views)) {
        fixed.update('ui.json\0'+digest(views))
        source.push(['ui.json',views])
    }
    for (const dir of ['game','godot','hot','resources']) {
        const hash=dir==='hot'?hot:dir==='resources'?data:fixed
        for (const [name,file] of files(inside(game,game+'/'+dir),n=>generated(dir+'/'+n))) {
            const sum=digest(file)
            hash.update(dir+'/'+name+'\0'+sum)
            if (dir==='resources' && name.startsWith('config/')) config.set(name,sum)
            source.push([dir+'/'+name,file])
        }
    }
    let tableRelease
    const folder='bin/config/'
    assert(!Object.hasOwn(settings,'require_tables') || typeof settings.require_tables==='boolean','require_tables must be a boolean in game.json')
    if (settings.require_tables || fs.existsSync(inside(game,game+'/'+folder))) {
        const file=inside(game,game+'/'+folder+'data/catalog.json')
        assert(fs.existsSync(file),'Missing '+file+'. Run just export in lin-xlsx-config with --client pointing to '+game)
        const catalog=json(file)
        assert(/^[a-f0-9]{64}$/.test(catalog.release),'Invalid table release in '+file)
        tableRelease=catalog.release
        const entries=['lin.toml','src/reader.lin','src/tables.lin','data/catalog.json']
        for(const id of Object.keys(catalog.tables)) {
            assert(/^[A-Za-z][A-Za-z0-9_]*$/.test(id),'Invalid table name')
            entries.push('src/'+id+'.lin','data/'+id+'.lcfg')
        }
        for(const entry of entries.sort()) {
            const file=inside(game,game+'/'+folder+entry)
            const hash=entry.startsWith('data/')?data:fixed
            hash.update(folder+entry+'\0'+digest(file))
            source.push([folder+entry,file])
        }
    }
    for (const dir of previewRoots) {
        for (const [name,file] of files(inside(root,dir),name=>ignorePreviewInput(dir,name))) fixed.update(dir+'/'+name+'\0'+digest(file))
    }
    const result={source,config,profiles,tableRelease,fixed:fixed.digest('hex'),hot:hot.digest('hex'),data:data.digest('hex')}
    result.tag=sha(result.fixed+result.hot+result.data)
    return result
}

export function snapshot(dir,state) {
    inside(root+'/bin/games',dir)
    assert.equal(path.basename(dir),'snapshot')
    fs.rmSync(dir,{force:true,recursive:true,maxRetries:3})
    // An empty module can consist entirely of an ignored placeholder.
    for (const name of ['hot','resources','game','godot']) fs.mkdirSync(dir+'/'+name,{recursive:true})
    for (const [name,file] of state.source) write(inside(dir,dir+'/'+name),fs.readFileSync(file))
}

export function choose(state,applied,requested,active=0) {
    if (state.fixed!==applied.fixed) throw Error('Fixed code, binding, scene or configuration changed. Press r to rebuild.')
    const profiles=state.profiles
    const changed=profiles.filter(p=>{
        const key='config/'+p.data+'.json'
        return state.config.get(key)!==applied.config.get(key)
    })
    const dataOnly=state.hot===applied.hot
    const tablesOnly=dataOnly && changed.length===0 && state.tableRelease!==applied.tableRelease
    const version=requested ?? (tablesOnly ? active : dataOnly && changed.length===1 ? changed[0].version : profiles.at(-1).version)
    assert(profiles.some(p=>p.version===version),'Missing profile '+version)
    return {version,dataOnly}
}

export function promote(out,dest,current) {
    const feed=inside(out,out+'/feed')
    const pointer=inside(feed,feed+'/current.json')
    const bytes=fs.readFileSync(pointer)
    const {release,version,issued}=JSON.parse(bytes)
    assert(/^[0-9a-f]{64}$/.test(release))
    const from=inside(feed,feed+'/updates/'+release)
    assert.equal(digest(inside(from,from+'/manifest.json')),release)
    const target=inside(dest,dest+'/updates/'+release)
    for (const [name,file] of files(from)) {
        const output=inside(target,target+'/'+name)
        if (!fs.existsSync(output)) write(output,fs.readFileSync(file))
        assert.equal(digest(output),digest(file))
    }
    const temp=inside(dest,dest+'/current.tmp')
    write(temp,bytes)
    if (!current()) return null
    fs.renameSync(temp,inside(dest,dest+'/current.json'))
    return {release,version,issued}
}

export function paths(id) {
    assert(/^[a-z][a-z0-9_]{0,47}$/.test(id) && !id.endsWith('_') && !id.includes('__'),'Invalid game ID')
    const candidates=['examples','games'].map(base=>slash(inside(root,base+'/'+id))).filter(dir=>fs.existsSync(inside(dir,dir+'/game.json')))
    assert(candidates.length===1,'Expected a unique project for '+id)
    return candidates[0]
}
