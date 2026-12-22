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
    const itemsFile=dir+'items.lcfg'
    const items=fs.readFileSync(itemsFile)
    // Read the exported row by ID. Editing the sheet order or item names
    // should never silently change which item the preview exercises.
    let at=77
    for(let i=0,count=Number(items.readBigInt64LE(69));i<count;i++) {
        if(items.readBigInt64LE(at)===1002n) break
        at+=24+Number(items.readBigInt64LE(at+8))
    }
    assert.equal(items.readBigInt64LE(at),1002n)
    const start=at+16, end=start+Number(items.readBigInt64LE(at+8))
    const oldName=items.subarray(start,end).toString('utf8')
    const newName=oldName==='Test Blade'?'QA Blade':'Test Blade'
    function patchItem(name,price) {
        const value=Buffer.from(name), n=Buffer.alloc(8), p=Buffer.alloc(8)
        n.writeBigInt64LE(BigInt(value.length))
        p.writeBigInt64LE(price)
        const data=Buffer.concat([items.subarray(0,at+8),n,value,p,items.subarray(end+8)])
        write(itemsFile,data)
        const doc=JSON.parse(text)
        doc.tables.items.version=sha(data)
        doc.tables.items.size=data.length
        const {release,...body}=doc
        doc.release=sha(JSON.stringify(body).slice(1,-1))
        write(catalog,JSON.stringify(doc))
        return doc.release
    }
    const detail=async (id,label)=>{
        const prefix='TOWER_DETAIL release='+id+' stock=2 name='
        const line=await session.waitFor(new RegExp('TOWER_DETAIL release='+id))
        assert(line.includes(prefix+label),line)
    }
    const release=patch(after)
    const state=inputs(session.src)
    const options=choose(state,initial,undefined,session.activeProfile)
    assert.deepEqual(options,{version:0,dataOnly:true})
    assert(await session.activate(options,()=>true))
    assert(session.lastOutput.some(line=>line.includes('TOWER_CONFIG damage='+after+' old='+baseline+' new='+release)),session.lastOutput.join("\n"))
    await detail(release,oldName)
    // Re-sign structurally valid bytes with an out-of-range value. The game must reject them.
    patch(0)
    await assert.rejects(session.activate(options,()=>true),/LIN_UPDATE_REJECTED/)
    assert.equal(session.app.exitCode,null)
    write(file,original)
    const changed=patchItem(newName,items.readBigInt64LE(end))
    assert(await session.activate(options,()=>true))
    await detail(changed,newName)
    const bad=patchItem('Rejected',0n)
    await assert.rejects(session.activate(options,()=>true),/LIN_UPDATE_REJECTED/)
    assert(!session.lastOutput.some(line=>line.includes('TOWER_DETAIL release='+bad)))
    write(itemsFile,items)
    write(catalog,text)
    assert(await session.activate(options,()=>true))
    assert(session.lastOutput.some(line=>line.includes('TOWER_CONFIG damage='+before+' old='+changed+' new='+baseline)),session.lastOutput.join("\n"))
    await detail(baseline,oldName)
    console.log('PASS visible item details refreshed and restored, invalid price rejected, inventory unchanged')
    assert.equal(digest(session.out+'/game.dll'),binary)
    console.log('PASS config',before,'->',after,'-> bad value rejected ->',before,'same process, same profile and binary')
}
