import fs from 'node:fs'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as equal} from 'node:util'
import {sdkPrefix,json,files,digest,inside,root,run,read} from '../../tools/shared/host.mjs'
export const pluginVersion = 'godot-lin-for-mini-game@0.2.0-preview'

export function fingerprints(dir) {
    inside(root + '/bin',dir)
    assert(fs.statSync(dir).isDirectory(),dir)
    return Object.fromEntries([...files(dir)].map(([name,file])=>[name,digest(file)]))
}
export function verifyGlue(dir) {
    const runtime = sdkPrefix+'plugins/godot-lin-for-mini-game/runtime'
    const eventPatch = read(runtime+'/event_targets.js').trim()
    assert.equal(digest(dir+'/adapter.js'),digest(runtime+'/adapter.js'),'Outdated WeChat adapter. Export again')
    const name = 'js/libs/godot.js'
    const {exporter,version,output_artifacts:table} = json(dir+'/.godot-mini-game-export.json')
    assert.equal(exporter+'@'+version,pluginVersion,'Outdated WeChat exporter. Export again')
    assert.equal(table[name].sha256,digest(dir+'/'+name),'Modified engine glue')
    assert.equal(read(dir+'/'+name).split(eventPatch).length,2,'Outdated canvas adapter')
    run(process.execPath,[sdkPrefix+'tests/platforms/wechat_targets.js',dir])
}
export function verified(id,folder) {
    const source = folder+'/packages/fixed'
    const report = json(folder+'/wechat_report.json')
    const identity = json(folder+'/identity.json')
    const current = fingerprints(source)
    assert(report.plugin === pluginVersion && equal(report.files,current) &&
        identity.game === id && identity.build === current['lin.wasm'],'WeChat export changed. Run just export '+id+' -p wechat')
    verifyGlue(source)
    return current
}
