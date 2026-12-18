// Mutate only the workspace compiler's disposable API check, never an authored file.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {files,inside,read,write} from '../tools/shared/host.mjs'

const [compiler,dir]=process.argv.slice(2)
assert(/^tmp_\d+$/.test(path.basename(dir)))
inside('bin/godot-api',dir)
const sources=[...files(dir)].filter(([name])=>name.endsWith('.lin') && !name.includes('/.lin/'))
for (const [name,file] of sources) assert.match(read(file),/^@file:NoGC$/m,name)
const probes=['services/services.lin','services/updates.lin','godot/src/variant.lin','godot/src/classes.lin',
    'godot/src/class_tags.lin','godot/src/name_cache_native.lin','godot/src/variant_native.lin']
for (const name of probes) {
    const file=inside(dir,path.join(dir,name))
    const original=fs.readFileSync(file)
    try {
        fs.appendFileSync(file,'\npub fun ManagedAllocationMustFail() -> List[I64] { [1,2] }\n')
        const result=spawnSync(compiler,['check',path.join(dir,name.split('/')[0])],
            {encoding:'utf8',timeout:45000,windowsHide:true})
        if (result.error) throw result.error
        const log=result.stdout+result.stderr
        assert.notEqual(result.status,0,'GC allocation compiled in '+name)
        assert.match(log,/SEM041.*@NoGC/,log.slice(0,640))
    } finally { write(file,original) }
}
console.log('PASS NoGC on',sources.length,'Lin files, compiler rejected all',probes.length,'allocation probes')
