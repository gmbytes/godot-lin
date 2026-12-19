// Validate the hosted Lin runtime before signing a game or installing an APK.
// The --bare binding probes intentionally have no runtime constructors.
import assert from 'node:assert/strict'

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
            loads.push({flags,off,addr,size,mem})
        } else if(kind===2) {
            check(!dynamic && size%16===0,'invalid PT_DYNAMIC')
            dynamic={off,size}
        } else if(mem>0) relro={addr,end:addr+mem}
    }
    check(dynamic,'missing PT_DYNAMIC')
    const tags=new Map()
    let end=false
    for(let i=dynamic.off;i<dynamic.off+dynamic.size;i+=16) {
        const tag=u64(i)
        if(!tag){end=true;break}
        if(![5,7,8,9,10,12,13,25,26,27,28].includes(tag))continue
        check(!tags.has(tag),'duplicate dynamic tag '+tag)
        tags.set(tag,u64(i+8))
    }
    check(end,'missing DT_NULL')
    // 单独从加载段解析数组并核对装载器实际应用的 RELATIVE 重定位。
    function offset(address,size,label) {
        const s=loads.find(x=>address>=x.addr && address-x.addr+size<=x.size)
        check(s && size>0,'invalid '+label)
        return address-s.addr+s.off
    }
    function entry(tag,label) {
        const slot=tags.get(tag)
        check(slot>0 && slot%8===0 && tags.get(tag+2)===8,'invalid '+label+' array')
        const address=u64(offset(slot,8,label))
        const size=tags.get(8)
        check(tags.get(9)===24 && size>0 && size%24===0,'invalid DT_RELA')
        const start=offset(tags.get(7),size,'relocation table')
        let found=0
        for(let i=start;i<start+size;i+=24) if(u64(i)===slot) {
            check(u64(i+8)===(machines[target]===183?1027:8) && u64(i+16)===address,'invalid relocation for '+label)
            found++
        }
        check(found===1,'missing or repeated relocation for '+label)
        return address
    }
    const init=entry(25,'DT_INIT'),fini=entry(26,'DT_FINI')
    for(const [name,pc] of [['DT_INIT',init],['DT_FINI',fini]]) {
        check(pc>0 && loads.some(s=>(s.flags&1) && pc>=s.addr && pc-s.addr<s.size),
            'missing or non-executable '+name+' in the Lin runtime')
        if(machines[target]===183)check(pc%4===0,'unaligned '+name)
    }
    check(init!==fini,'DT_INIT and DT_FINI must differ')
    const str=tags.get(5), len=tags.get(10)
    const section=loads.find(s=>str>=s.addr && str-s.addr+len<=s.size)
    check(section && len>0,'invalid dynamic string table')
    const strings=section.off+(str-section.addr)
    const names = bytes.subarray(strings,strings+len)
    check(!names.includes('__libc_start_main\0'),'executable libc startup in a shared library')
    if(target.endsWith('-android')) check(!names.includes('\0__errno_location\0'),'Android Bionic requires __errno instead of __errno_location')
    check(relro,'missing PT_GNU_RELRO')
    if(target.endsWith('-android')) {
        check(relro.end%16384===0 || loads.some(s=>s.addr<=relro.addr && s.addr+s.mem===relro.end),
            'GNU_RELRO end is not 16 KiB aligned within LOAD segment')
    }
    return {init,fini}
}
