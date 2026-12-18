import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {read} from '../../tools/shared/host.mjs'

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
            readFileSync:name=>files.get(name),
            statSync:name=>({isFile:()=>files.has(name),size:files.get(name)?.byteLength}),
            renameSync:(name,dest)=>{files.set(dest,files.get(name)); files.delete(name)},
            unlinkSync:name=>files.delete(name)
        })
    }
    const context=vm.createContext({wx,ArrayBuffer,Uint8Array,TextEncoder})
    vm.runInContext(read('framework/platforms/web/lin_host.js'),context)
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
    assert.equal(file(4,dest),1)
    assert.equal(files.size,0)
})
