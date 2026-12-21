// Operate only on the isolated preview snapshot. The source workbook stays untouched.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {read,write,sha,digest} from '../../tools/shared/host.mjs'
import {inputs,choose} from '../../tools/editor/preview.mjs'

export async function checkConfig(session,initial) {
    const dir=session.src+'/bin/config/data/'
    const catalog=dir+'catalog.json', file=dir+'towers.lcfg'
    const original=fs.readFileSync(file), text=read(catalog)
    const baseline=JSON.parse(text).release
    const binary=digest(session.out+'/game.dll')
    const row=77
    assert.equal(original.readBigInt64LE(row),0n)
    const damage=row+16+Number(original.readBigInt64LE(row+8))
    const before=Number(original.readBigInt64LE(damage)), after=before===16?12:16
    function patch(value) {
        const data=Buffer.from(original)
        data.writeBigInt64LE(BigInt(value),damage)
        write(file,data)
        const doc=JSON.parse(text)
        doc.tables.towers.version=sha(data)
        const {release,...body}=doc
        doc.release=sha(JSON.stringify(body).slice(1,-1))
        write(catalog,JSON.stringify(doc))
        return doc.release
    }
    const release=patch(after)
    const state=inputs(session.src)
    const options=choose(state,initial,undefined,session.activeProfile)
    assert.deepEqual(options,{version:0,dataOnly:true})
    assert(await session.activate(options,()=>true))
    assert(session.lastOutput.some(line=>line.includes('TOWER_CONFIG damage='+after+' old='+baseline+' new='+release)),session.lastOutput.join("\n"))
    // Re-sign structurally valid bytes with an out-of-range value. The game must reject them.
    patch(0)
    await assert.rejects(session.activate(options,()=>true),/LIN_UPDATE_REJECTED/)
    assert.equal(session.app.exitCode,null)
    write(file,original)
    write(catalog,text)
    assert(await session.activate(options,()=>true))
    assert(session.lastOutput.some(line=>line.includes('TOWER_CONFIG damage='+before+' old='+release+' new='+baseline)),session.lastOutput.join("\n"))
    assert.equal(digest(session.out+'/game.dll'),binary)
    console.log('PASS config',before,'->',after,'-> bad value rejected ->',before,'same process, same profile and binary')
}
