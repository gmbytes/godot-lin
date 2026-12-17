// Validate the hosted Lin runtime before signing a game or installing an APK.
// The --bare binding probes intentionally have no runtime constructors.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const machines = {'aarch64-android':183,'x86_64-android':62,'x86_64-linux':62}
export function checkGameElf(bytes,target) {
    const check = (ok,why)=>assert(ok,target+' libgame.so: '+why)
    check(Object.hasOwn(machines,target),'unsupported ELF target')
    check(bytes.length>=64 && bytes.toString('hex',0,7)==='7f454c46020101','expected little-endian ELF64')
    const u16=offset=>bytes.readUInt16LE(offset), u32=offset=>bytes.readUInt32LE(offset)
    const u64=offset=>{
        const n=Number(bytes.readBigUInt64LE(offset))
        check(Number.isSafeInteger(n),'invalid ELF offset')
        return n
    }
    check(u16(16)===3 && u16(18)===machines[target],'expected shared object for this architecture')
    const start=u64(32), stride=u16(54), count=u16(56)
    check(stride===56 && start>=64 && start+count*stride<=bytes.length,'bad program header table')
    const loads=[]
    let dynamic, relro
    for(let i=0;i<count;i++) {
        const at=start+i*stride, kind=u32(at)
        if (kind!==1 && kind!==2 && kind!==0x6474e552) continue
        const flags=u32(at+4), off=u64(at+8), addr=u64(at+16), size=u64(at+32), mem=u64(at+40)
        check(size<=mem && off+size<=bytes.length,'truncated segment')
        if(kind===1) {
            const align=u64(at+48)
            check(!(flags&1 && flags&2),'writable executable segment')
            check(align>=(target.endsWith('-android')?16384:4096) &&
                Number.isInteger(Math.log2(align)) && off%align===addr%align,'invalid LOAD alignment')
            loads.push({flags,off,addr,size})
        } else if(kind===2) {
            check(!dynamic && size%16===0,'invalid PT_DYNAMIC')
            dynamic={off,size}
        } else relro=mem>0
    }
    check(dynamic,'missing PT_DYNAMIC')
    const tags=new Map()
    let end=false
    for(let i=dynamic.off;i<dynamic.off+dynamic.size;i+=16) {
        const tag=u64(i)
        if(!tag){end=true;break}
        if(![5,10,12,13].includes(tag))continue
        check(!tags.has(tag),'duplicate dynamic tag '+tag)
        tags.set(tag,u64(i+8))
    }
    check(end,'missing DT_NULL')
    const init=tags.get(12),fini=tags.get(13)
    for(const [name,pc] of [['DT_INIT',init],['DT_FINI',fini]]) {
        check(pc>0 && loads.some(s=>(s.flags&1) && pc>=s.addr && pc-s.addr<s.size),
            'missing or non-executable '+name+' in the Lin runtime')
        if(machines[target]===183)check(pc%4===0,'unaligned '+name)
    }
    check(init!==fini,'DT_INIT and DT_FINI must differ')
    const str=tags.get(5), len=tags.get(10)
    const section=loads.find(s=>str>=s.addr && str-s.addr+len<=s.size)
    check(section && len>0,'invalid dynamic string table')
    const offset=section.off+(str-section.addr)
    check(!bytes.subarray(offset,offset+len).includes('__libc_start_main\0'),'executable libc startup in a shared library')
    check(relro,'missing PT_GNU_RELRO')
    return {init,fini}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    const [path,target]=process.argv.slice(2)
    const {init,fini}=checkGameElf(fs.readFileSync(path),target)
    console.log('PASS Lin shared runtime',target,'DT_INIT=0x'+init.toString(16),'DT_FINI=0x'+fini.toString(16))
}
