import test from 'node:test'
import assert from 'node:assert/strict'
import {checkGameElf} from '../../tools/shared/elf.mjs'

// A self-contained ELF image so the checks run before any cross-builds.
function fixture(machine=183) {
    const b=Buffer.alloc(768)
    b.write('7f454c46020101',0,'hex')
    b.writeUInt16LE(3,16)
    b.writeUInt16LE(machine,18)
    b.writeBigUInt64LE(64n,32)
    b.writeUInt16LE(56,54)
    b.writeUInt16LE(3,56)
    const put=(off,n)=>b.writeBigUInt64LE(BigInt(n),off)
    for(const [i,type,off,size,flags] of [[0,1,0,768,5],[1,2,320,80,4],[2,0x6474e552,512,64,4]]) {
        const p=64+i*56
        b.writeUInt32LE(type,p)
        b.writeUInt32LE(flags,p+4)
        put(p+8,off)
        put(p+16,0x4000+off)
        put(p+32,size)
        put(p+40,size)
        put(p+48,16384)
    }
    for(const [off,tag,value] of [[320,12,0x4100],[336,13,0x4110],[352,5,0x4200],[368,10,64]]) {
        put(off,tag)
        put(off+8,value)
    }
    return b
}
const arm='aarch64-android'
test('hosted Lin ELF loaders accept executable constructors for all three targets',()=>{
    assert.deepEqual(checkGameElf(fixture(),arm),{init:0x4100,fini:0x4110})
    for(const target of ['x86_64-linux','x86_64-android']) checkGameElf(fixture(62),target)
})
test('catch missing Android constructors and unusable entry points before installation',()=>{
    for(const [offset,value,failure] of [
        [320,21,/DT_INIT/],[336,21,/DT_FINI/],[328,0,/DT_INIT/],[344,0x4100,/must differ/],
        [328,0x4101,/unaligned/],[344,0x5000,/DT_FINI/],[68,4,/DT_INIT/],[68,7,/writable/],
        [112,4096,/alignment/],[176,0,/RELRO/],[360,0x6000,/string table/],[384,1,/DT_NULL/]
    ]) {
        const data=fixture()
        data.writeUInt32LE(value,offset)
        assert.throws(()=>checkGameElf(data,arm),failure)
    }
    const app=fixture()
    app.write('__libc_start_main\0',513)
    assert.throws(()=>checkGameElf(app,arm),/executable libc/)
    assert.throws(()=>checkGameElf(fixture(62),arm),/architecture/)
    assert.throws(()=>checkGameElf(fixture().subarray(0,700),arm),/truncated/)
})
