import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {sdkPrefix,read} from '../../tools/shared/host.mjs'

// Instantiate the shipped host and exercise the WASM imports at their real boundary.
async function service(t, extra={}) {
    const requests=[]
    const files=new Map()
    const labels=new Map()
    const root='wxfile://test'
    const wx={
        ...extra,
        env:{USER_DATA_PATH:root},getStorageSync() {},
        request(options) {
            const task={options,aborted:false,onHeadersReceived(fn){this.headers=fn},
                abort(){ this.aborted=true; options.fail({errMsg:'aborted'}) }}
            requests.push(task)
            return task
        },
        getFileSystemManager:()=>({
            writeFileSync:(name,data)=>files.set(name,data),
            readFileSync:(name,encoding,start=0,size)=>files.get(name).slice(start,size==null?undefined:start+size),
            statSync:name=>({isFile:()=>files.has(name),size:files.get(name)?.byteLength}),
            renameSync:(name,dest)=>{files.set(dest,files.get(name)); files.delete(name)},
            unlinkSync:name=>files.delete(name)
        })
    }
    const context=vm.createContext({wx,ArrayBuffer,Uint8Array,TextEncoder})
    vm.runInContext(read(sdkPrefix+'framework/platforms/web/lin_host.js'),context)
    const memory=new ArrayBuffer(65536)
    let env
    const add=value=>{ const id=labels.size+1; labels.set(id,value); return id }
    const game=await context.createLinHost(async imports=>{
        env=imports.env
        return {exports:{lin_notify(){}}}
    },bytes=>new TextDecoder().decode(bytes))
    game.attach({call(){},memory:()=>memory,alloc:()=>8,free(){},
        get(id,kind,ptr,cap) {
            const value=labels.get(id)
            const bytes=kind===4 ? new TextEncoder().encode(value) : value
            if (cap>=bytes.length) new Uint8Array(memory,ptr,cap).set(bytes)
            return bytes.length
        },
        put(kind,ptr,len) {
            assert.equal(kind,29)
            return add(new Uint8Array(memory,ptr,len).slice())
        }
    })
    t.after(()=>game.notify(11))
    return {env,add,requests,files,labels,game}
}

test('WeChat gravity is lazy, ignores stale listeners and stops while hidden',async t=>{
    let show,hide,active,starts=0,stops=0
    const {env,game}=await service(t,{
        onShow(fn) {show=fn},onHide(fn) {hide=fn},
        startAccelerometer(opts) {starts++; assert.equal(opts.interval,'ui'); opts.success()},
        onAccelerometerChange(fn) {active=fn},
        offAccelerometerChange(fn) {assert.equal(fn,active); active=null},
        stopAccelerometer() {stops++}
    })
    const sample=()=>[env.gd_screen(11),env.gd_screen(12),env.gd_screen(13)]
    env.gd_screen(0)
    assert.equal(starts,0)
    assert.deepEqual(sample(),[0,0,0])
    const late=active
    active({x:-0.9,y:0.1,z:0.3})
    const [time,x,y]=sample()
    assert(time>0 && x===-0.9 && y===0.1)
    active({x:NaN,y:Infinity})
    assert.deepEqual(sample(),[time,x,y])
    hide(); hide()
    assert.deepEqual(sample(),[0,0,0])
    assert.equal(active,null)
    show(); show()
    assert.deepEqual([starts,stops],[2,1])
    late({x:1,y:0})
    assert.deepEqual(sample(),[0,0,0])
    active({x:0,y:-1})
    assert.equal(sample()[2],-1)
    game.notify(11)
    assert.equal(active,null)
    assert.equal(stops,2)
})

test('Missing or rejected WeChat accelerometer keeps window orientation without retrying each frame',async t=>{
    const absent=await service(t)
    assert.equal(absent.env.gd_screen(11),0)
    let count=0
    const denied=await service(t,{
        startAccelerometer(opts) {count++;opts.fail()},
        stopAccelerometer() {},onAccelerometerChange() {},offAccelerometerChange() {}
    })
    for (let i=0;i<20;i++) assert.equal(denied.env.gd_screen(11),0)
    assert.equal(count,1)
})

test('WeChat requests bound payloads, preserve status and isolate late completions',async t=>{
    const {env,requests,add,labels,game}=await service(t)
    const req=env.gd_request, url=add('https://fixtures.invalid/current.json')
    const start=()=>req(1,url,4,2000)
    assert.equal(req(1,url,16777217,100),0)
    assert.equal(req(1,url,1,0),0)
    const id=start()
    assert.equal(req(2,id),0)
    req(4,id)
    assert(requests[0].aborted)
    const next=start()
    requests[0].options.success({statusCode:200,data:new ArrayBuffer(1)})
    assert.equal(req(2,id),-1)
    assert.equal(req(2,next),0)
    requests[1].headers({header:{'CONTENT-LENGTH':'5'}})
    assert(requests[1].aborted)
    assert.equal(req(2,next),-3)
    assert.equal(req(3,next),0)
    const large=start()
    requests[2].options.success({statusCode:200,data:new ArrayBuffer(5)})
    assert.equal(req(2,large),-3)
    const unavailable=start()
    requests[3].options.success({statusCode:503})
    assert.equal(req(2,unavailable),503)
    const fine=start()
    const value=new Uint8Array([1,0,255,19])
    requests[4].options.success({statusCode:200,data:value.buffer})
    assert.equal(req(2,fine),200)
    assert.deepEqual(labels.get(req(3,fine)),value)
    req(4,fine)
    assert.equal(req(3,fine),0)
    start()
    game.notify(11)
    assert(requests[5].aborted)
})

test('WeChat user files enforce scope, lengths, temporary rename and owned byte copies',async t=>{
    const {env,files,labels,add}=await service(t)
    const file=env.gd_files, data=add(new Uint8Array([7,8,9]))
    for(const path of ['res://package.json','user://other/test','user://lin/../file',
        'user://lin/x/%2Ffile','user://lin/x\\..\\file','user://lin/a//b','user://lin/']) {
        assert.equal(file(6,add(path),data),0)
    }
    assert.equal(files.size,0)
    const temp=add('user://lin/test/state/updates/tmp.json.part')
    const dest=add('user://lin/test/state/updates/current.json')
    assert.equal(file(6,temp,data),1)
    assert.equal(file(5,temp,add('user://other/outside')),0)
    assert.equal(file(5,temp,dest),1)
    assert.equal(file(1,temp),0)
    assert.equal(file(1,dest),1)
    assert.equal(file(2,dest,0,2),0)
    assert.deepEqual(labels.get(file(2,dest,0,3)),labels.get(data))
    assert.equal(file(7,dest,0,0),3)
    assert.deepEqual(labels.get(file(8,dest,1,2)),new Uint8Array([8,9]))
    for (const [start,size] of [[-1,1],[3,1],[1,3],[0,0],[0,1048577],[0.5,1],[1,1.5]]) {
        assert.equal(file(8,dest,start,size),0)
    }
    assert.equal(file(8,add('user://lin/../outside'),0,1),0)
    assert.equal(file(4,dest),1)
    assert.equal(files.size,0)
})

test('typed Web and WeChat calls check layouts, borrowed slots, results and cleanup',async ()=>{
    const context=vm.createContext({})
    vm.runInContext(read(sdkPrefix+'framework/platforms/web/lin_host.js'),context)
    const lin=new ArrayBuffer(4096), engine=new ArrayBuffer(4096)
    const bytes=new Uint8Array(lin), decode=b=>new TextDecoder().decode(b)
    const text=(ptr,s)=>bytes.set(new TextEncoder().encode(s),ptr)
    text(16,'Node')
    text(32,'get_child')
    const frame=new Int32Array(lin,64,3)
    new DataView(lin).setBigInt64(128,7n,true)
    let typed,calls=0,output=2,retained,full=false
    const stack=[-1,24,29]
    const push=kind=>stack.push(kind)-1
    const game=await context.createLinHost(async ({env})=>{
        typed=env.gd_typed
        return {exports:{memory:{buffer:lin}}}
    },decode)
    game.attach({
        memory:()=>engine,alloc:()=>8,free(){},top:()=>stack.length-1,pop:i=>{ stack.length=i+1 },
        type:i=>stack[i]??-1,
        keep:i=>{ if (full) return 0; retained=stack[i]; return 41 },
        drop:id=>{ assert.equal(id,41); retained=undefined },
        put(kind,p,size) {
            const data=new DataView(engine,p,size)
            if(kind===-2) {
                assert.equal(data.getInt32(0,true),41)
                return push(retained)
            }
            assert.equal(kind,2)
            assert.equal(data.getBigInt64(0,true),7n)
            return push(kind)
        },
        call(i,p,n,slots,count) {
            calls++
            assert.equal(i,1)
            assert.equal(decode(new Uint8Array(engine,p,n)),'get_child')
            assert.equal(count,1)
            const slot=new Int32Array(engine,slots,1)[0]
            assert.equal(stack[slot],frame[0])
            return push(output)
        },
        get(id,kind,p,n) {
            assert.equal(stack[id],kind)
            new DataView(engine).setBigInt64(p,-23n,true)
            return n
        }
    })
    const call=(kind=2,out=144)=>typed(1,1,16,4,32,9,64,1,kind,out)
    frame.set([2,128,8])
    assert.equal(call(),1)
    assert.equal(new DataView(lin).getBigInt64(144,true),-23n)
    assert.equal(typed(2,1,16,4,32,9,64,1,2,144),0)
    assert.equal(typed(1,1,16,4,32,9,4092,1,2,144),0)
    assert.equal(typed(1,1,16,4,32,9,4097,0,2,144),0)
    assert.equal(typed(1,1,16,4,0,9,64,1,2,144),0)
    for(const bad of [[2,128,4],[2,4094,8],[2,1,-1],[27,2,-1],[0,3,-1],[38,0,-1]]) {
        frame.set(bad)
        assert.equal(call(),0)
        assert.deepEqual(stack,[-1,24,29])
    }
    assert.equal(calls,1,'malformed arguments are rejected before dispatch')
    frame.set([29,2,-1])
    assert.equal(call(),1)
    output=28
    assert.equal(call(),0,'mismatched result is discarded')
    assert.deepEqual(stack,[-1,24,29])
    frame.set([2,128,8])
    assert.equal(call(28,0),3,'one borrowed result survives temporary arguments')
    assert.equal(retained,undefined)
    assert.deepEqual(stack,[-1,24,29,28])
    full=true
    const mark=stack.length-1
    const result=call(28,0)
    assert.ok(result>mark && stack[result]===28,'a full retain table cannot lose a result after dispatch')
    stack.length=mark+1
    assert.deepEqual(stack,[-1,24,29,28])
    assert.equal(retained,undefined)
})
