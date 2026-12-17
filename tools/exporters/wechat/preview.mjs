import fs from 'node:fs'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as equal} from 'node:util'
import {json, save, files, digest, exists, inside, temporary, root, run, read} from '../../shared/host.mjs'
export const pluginVersion = 'godot-lin-for-mini-game@0.1.0'

const settings = ['project.config.json','project.private.config.json']
const generated = hashes => Object.fromEntries(Object.entries(hashes).filter(([name])=>!settings.includes(name)))
export function fingerprints(dir) {
    inside(root + '/bin',dir)
    assert(fs.statSync(dir).isDirectory(),dir)
    return Object.fromEntries([...files(dir)].map(([name,file])=>[name,digest(file)]))
}
export function verifyGlue(dir) {
    const runtime = 'plugins/godot-lin-for-mini-game/runtime'
    const eventPatch = read(runtime+'/event_targets.js').trim()
    assert.equal(digest(dir+'/adapter.js'),digest(runtime+'/adapter.js'),'Outdated WeChat adapter. Export again')
    const name = 'js/libs/godot.js'
    const table = json(dir+'/.godot-mini-game-export.json').output_artifacts
    assert.equal(table[name].sha256,digest(dir+'/'+name),'Modified engine glue')
    assert.equal(read(dir+'/'+name).split(eventPatch).length,2,'Outdated canvas adapter')
    run(process.execPath,['tests/platforms/wechat_targets.js',dir])
}
export function verified(id,folder,verify = verifyGlue) {
    const source = folder+'/packages/fixed'
    const report = json(folder+'/wechat_report.json')
    const identity = json(folder+'/identity.json')
    const current = fingerprints(source)
    assert(report.plugin === pluginVersion && equal(report.files,current) &&
        identity.game === id && identity.build === current['lin.wasm'],'WeChat export changed. Run just export '+id+' -p wechat')
    verify(source)
    return current
}

export function sync(id,folder,base = 'bin/devtools/wechat',verify = verifyGlue,commit = fs.renameSync) {
    const hashes = verified(id,folder,verify)
    inside(root + '/bin',base)
    const dest = inside(base,base+'/'+id)
    const state = inside(base,base+'/.state/'+id+'.json')
    const previous = inside(base,base+'/.state/'+id+'.previous')
    fs.mkdirSync(base+'/.state',{recursive:true})
    assert(!exists(previous),'Recover previous project first: '+previous)
    let before
    if (exists(dest)) {
        assert(exists(state),'Unmanaged project: '+dest)
        before = fingerprints(dest)
        const old = json(state)
        assert(old.game === id && equal(old.files,generated(before)),'Local files changed outside IDE settings: '+dest)
        if (equal(generated(before),generated(hashes)) && settings.every(k=>Object.hasOwn(before,k))) return dest
    }
    const tmp = temporary(base,'.sync_')
    const staged = tmp.dir+'/project'
    try {
        fs.cpSync(folder+'/packages/fixed',staged,{recursive:true})
        assert.deepEqual(fingerprints(staged),hashes,'Export changed during copy')
        for (const s of settings) if (before?.[s]) fs.copyFileSync(dest+'/'+s,staged+'/'+s)
        save(tmp.dir+'/state.json',{game:id,files:generated(hashes)})
        if (before) {
            assert.deepEqual(fingerprints(dest),before,'IDE changed during copy')
            fs.renameSync(dest,previous)
        }
        try {
            fs.renameSync(staged,dest)
            try { commit(tmp.dir+'/state.json',state) }
            catch (e) { fs.renameSync(dest,staged); throw e }
        } catch (e) {
            if (before && !exists(dest)) fs.renameSync(previous,dest)
            throw e
        }
        if (before) {
            assert.deepEqual(fingerprints(previous),before,'Changed project preserved at '+previous)
            fs.renameSync(previous,tmp.dir+'/old')
        }
        return dest
    } finally { tmp.close() }
}
