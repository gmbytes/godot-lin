import fs from 'node:fs'
import path from 'node:path'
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

// Windows 开发者工具会锁定已打开的工程目录。目录结构不变时逐个替换
// 受管文件，保持目录和两份个人配置原位，最后更新入口和同步摘要。
function updateOpenProject(dest,staged,before,hashes,previous,commit) {
    const changed = Object.keys(generated(hashes)).filter(k=>before[k]!==hashes[k])
    changed.sort((a,b)=>Number(a==='game.js')-Number(b==='game.js'))
    const installed = []
    fs.mkdirSync(previous)
    try {
        for (const name of changed) {
            const file = inside(dest,dest+'/'+name)
            const backup = inside(previous,previous+'/'+name)
            fs.mkdirSync(path.dirname(backup),{recursive:true})
            fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL)
            assert.equal(digest(backup),before[name],'Modified while syncing: '+name)
            fs.renameSync(inside(staged,staged+'/'+name),file)
            installed.push(name)
        }
        assert.deepEqual(generated(fingerprints(dest)),generated(hashes))
        commit()
    } catch (error) {
        for (const name of installed.reverse()) {
            const file = inside(dest,dest+'/'+name)
            assert.equal(digest(file),hashes[name],'Recover local changes from '+previous)
            fs.renameSync(inside(previous,previous+'/'+name),file)
        }
        fs.renameSync(previous,path.join(path.dirname(staged),'old'))
        throw error
    }
    fs.renameSync(previous,path.join(path.dirname(staged),'old'))
}

export function sync(id,folder,{
    base = 'bin/dist',verify = verifyGlue,commit = fs.renameSync,legacy = 'bin/devtools/wechat',fresh = false
} = {}) {
    const hashes = verified(id,folder,verify)
    inside(root + '/bin',base)
    const name = id+'_wechat_wasm32'
    const dest = inside(base,base+'/'+name)
    const state = inside(base,base+'/.state/'+name+'.json')
    const previous = inside(base,base+'/.state/'+name+'.previous')
    fs.mkdirSync(base+'/.state',{recursive:true})
    assert(!exists(previous),'Recover previous project first: '+previous)
    let before, settingsDir
    if (exists(dest)) {
        assert(exists(state),'Unmanaged project: '+dest)
        before = fingerprints(dest)
        const old = json(state)
        assert(old.game === id && equal(old.files,generated(before)),'Local files changed outside IDE settings: '+dest)
        if (!fresh && equal(generated(before),generated(hashes)) && settings.every(k=>Object.hasOwn(before,k))) return dest
        if (!fresh) settingsDir = dest
    } else if (!fresh && !exists(state) && exists(legacy+'/.state/'+id+'.json') && exists(legacy+'/'+id)) {
        // 只在首次迁移时读取旧工程设置。旧目录保留给仍在使用它的开发者。
        const old = inside(root+'/bin',legacy+'/.state/'+id+'.json')
        if (json(old).game === id) settingsDir = inside(root+'/bin',legacy+'/'+id)
    }
    const tmp = temporary(base,'.sync_')
    const staged = tmp.dir+'/project'
    try {
        fs.cpSync(folder+'/packages/fixed',staged,{recursive:true})
        assert.deepEqual(fingerprints(staged),hashes,'Export changed during copy')
        if (fresh) {
            // Explicit new-account import. Neither the old IDE configuration nor
            // a build-time AppID should select another account for the user.
            const config = json(staged+'/project.config.json')
            assert.equal(config.compileType,'game')
            save(staged+'/project.config.json',{...config,appid:'touristappid'})
            save(staged+'/project.private.config.json',{})
        }
        if (settingsDir) for (const s of settings) {
            const file = inside(settingsDir,settingsDir+'/'+s)
            if (exists(file)) fs.copyFileSync(file,staged+'/'+s)
        }
        save(tmp.dir+'/state.json',{game:id,files:generated(hashes)})
        if (before) {
            assert.deepEqual(fingerprints(dest),before,'IDE changed during copy')
            if (!fresh && equal(Object.keys(before).sort(),Object.keys(hashes).sort())) {
                updateOpenProject(dest,staged,before,hashes,previous,()=>commit(tmp.dir+'/state.json',state))
                return dest
            }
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
