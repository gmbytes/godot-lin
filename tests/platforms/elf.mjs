import test from 'node:test'
import assert from 'node:assert/strict'
import {checkGameElf} from './elf_check.mjs'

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
    for(const [i,type,off,size,flags] of [[0,1,0,768,5],[1,2,320,160,4],[2,0x6474e552,512,256,4]]) {
        const p=64+i*56
        b.writeUInt32LE(type,p)
        b.writeUInt32LE(flags,p+4)
        put(p+8,off)
        put(p+16,0x4000+off)
        put(p+32,size)
        put(p+40,size)
        put(p+48,16384)
    }
    for(const [off,tag,value] of [[320,25,0x4240],[336,26,0x4248],[352,5,0x4200],[368,10,64],
        [384,27,8],[400,28,8],[416,7,0x4260],[432,8,48],[448,9,24]]) {
        put(off,tag)
        put(off+8,value)
    }
    for(const [slot,at,address] of [[576,608,0x4100],[584,632,0x4110]]) {
        put(slot,address)
        put(at,0x4000+slot)
        put(at+8,machine===183?1027:8)
        put(at+16,address)
    }
    return b
}
const arm='aarch64-android'
test('hosted Lin ELF loaders accept executable constructors for all three targets',()=>{
    assert.deepEqual(checkGameElf(fixture(),arm),{init:0x4100,fini:0x4110})
    for(const target of ['x86_64-linux','x86_64-android']) checkGameElf(fixture(62),target)
})
test('Android expects Bionic errno while Linux retains the glibc import',()=>{
    for(const target of [arm,'x86_64-android','x86_64-linux']) {
        const data=fixture(target===arm?183:62)
        data.write('__errno_location\0',513)
        if(target.endsWith('-android')) assert.throws(()=>checkGameElf(data,target),/Bionic/)
        else checkGameElf(data,target)
        data.write('__errno\0',513)
        checkGameElf(data,target)
    }
})
test('catch missing Android constructors and unusable entry points before installation',()=>{
    for(const [offset,value,failure] of [
        [320,21,/DT_INIT/],[336,21,/DT_FINI/],[328,0,/DT_INIT/],[344,0x4240,/must differ/],
        [328,0x4241,/DT_INIT/],[344,0x5000,/DT_FINI/],
        [392,0,/DT_INIT/],[408,16,/DT_FINI/],[616,8,/relocation/],[624,0x4200,/relocation/],[632,0,/relocation/],[68,4,/DT_INIT/],[68,7,/writable/],
        [112,4096,/alignment/],[176,0,/RELRO/],[104,784,/RELRO end/],[360,0x6000,/string table/],[464,1,/DT_NULL/]
    ]) {
        const data=fixture()
        data.writeUInt32LE(value,offset)
        assert.throws(()=>checkGameElf(data,arm),failure)
    }
    for(const [pc,error] of [[0x4101,/unaligned/],[0x5000,/non-executable/]]) {
        const image=fixture()
        for(const offset of [576,624]) image.writeUInt32LE(pc,offset)
        assert.throws(()=>checkGameElf(image,arm),error)
    }
    const app=fixture()
    app.write('__libc_start_main\0',513)
    assert.throws(()=>checkGameElf(app,arm),/executable libc/)
    assert.throws(()=>checkGameElf(fixture(62),arm),/architecture/)
    assert.throws(()=>checkGameElf(fixture().subarray(0,700),arm),/truncated/)
})
