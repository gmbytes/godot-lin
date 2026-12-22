import {pressDuration,resolveTap} from './touch.js'
// 仅由本机测试页加载。保留导出的 game.js 和两个 WASM，用 Chrome 提供 WebGL。
const stage = document.getElementById('canvas')
let {width:windowWidth,height:windowHeight} = stage
let pixelRatio = 1, safeArea, capsule
const metrics = () => ({windowWidth,windowHeight,pixelRatio,safeArea,platform:'devtools'})
const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
const handlers = {show:new Set(),hide:new Set(),resize:new Set()}
const storage = new Map()
async function pauseAndResume() {
    // Native mini games sometimes repeat the initial onShow or report a duplicate hide.
    const send = name => { for (const fn of handlers[name]) fn({scene:1001}) }
    send('show')
    send('hide')
    send('hide')
    await delay(280)
    send('show')
    send('show')
    await delay(100)
    report('WX_LIFECYCLE_DONE')
}
const messages = []
// 模拟微信宿主。不能由 Chrome 暗中提供浏览器特有的随机数、图标或网络接口。
const secureRandom = window.crypto.getRandomValues.bind(window.crypto)
const request = window.fetch.bind(window)
for (const key of ['crypto','Blob','URL','FileReader','XMLHttpRequest','Request','Response','fetch',
    'TextEncoder','TextDecoder','HTMLCanvasElement','AudioContext','MutationObserver','ResizeObserver']) {
    Object.defineProperty(window,key,{value:undefined,configurable:true})
}
let pending = Promise.resolve()
function report(...args) {
    const line = args.map(arg=>arg?.stack || String(arg)).join(' ')
    messages.push(line)
    pending = pending.then(()=>request('/__test',{method:'POST',body:line}))
}
function fail(...errors) { report('WEB_FAILURE',...errors) }
addEventListener('error',e=>fail(e.error || e.message))
addEventListener('unhandledrejection',e=>fail(e.reason))
Object.assign(console,{log:report,info:report,warn:report,error:fail})

// 微信画布没有浏览器的 parentElement，不能把真实 DOM 节点直接交给适配器。
window.GameGlobal = {canvas:{
    getContext:stage.getContext.bind(stage),
    get width(){return stage.width}, set width(v){stage.width=v},
    get height(){return stage.height}, set height(v){stage.height=v}
}}
window.WXWebAssembly = Object.create(WebAssembly)
WXWebAssembly.instantiate = async (name,imports) => {
    if (name !== 'lin.wasm' && name !== 'engine/godot.wasm.br') throw Error(name)
    const file = name === 'lin.wasm' ? name : 'godot.wasm'
    return WebAssembly.instantiate(await (await request(file)).arrayBuffer(),imports)
}

async function waitFor(text,start=0) {
    for (let i=0;i<(start ? 120 : 400);i++) {
        if (messages.slice(start).some(line=>line.includes(text))) return
        await delay(100)
    }
    throw Error('Missing '+text)
}

// The physical WeChat window never changes orientation. Emit only gravity
// samples, so the production Lin layout and the engine's inverse input
// transform are both exercised. Never rotate the synthetic touch points.
let held = 0, listener, timer, sampling=false
function phone(w,h,dpr) {
    windowWidth=w
    windowHeight=h
    pixelRatio=dpr
    safeArea={left:0,top:44,right:w,bottom:h-20}
    capsule={left:w-108,top:50,width:96,height:32}
}
function accelerometer() {
    Object.assign(wx,{
        startAccelerometer({success}) {
            if (timer) throw Error('Duplicate accelerometer listener')
            timer=setInterval(()=>{if (sampling) listener?.({x:-held*0.97,y:held ? 0.03 : -0.98,z:0.12})},70)
            success()
        },
        onAccelerometerChange(fn) {listener=fn},
        offAccelerometerChange(fn) {if (listener===fn) listener=null},
        stopAccelerometer() {clearInterval(timer); timer=null}
    })
}
let clearColor
async function hold(turn,initial=false) {
    if (!initial && held===turn) return
    const start=initial ? 0 : messages.length
    held=turn
    await waitFor((clearColor?'LIN_VIEWPORT ':'UI_LAYOUT ') + (clearColor?'turn='+turn+' portrait='+(turn===0):''),start)
    if (!clearColor) {
        await waitFor('turn='+turn+' portrait='+(turn===0),start)
        await waitFor('UI_TARGET ',start)
    }
    await delay(200)
    if (!listener) throw Error('No accelerometer listener')
    for (const line of messages.slice(start)) {
        if (!line.startsWith('UI_TARGET ')) continue
        const [,name,x,y,w,h]=line.split(' ')
        const px=Number(x)*windowWidth/w,py=Number(y)*windowHeight/h
        if (!(px>=safeArea.left && px<safeArea.right && py>=safeArea.top && py<safeArea.bottom) ||
            (px>=capsule.left && px<capsule.left+capsule.width && py>=capsule.top && py<capsule.top+capsule.height))
            throw Error('Unsafe touch target '+name+' in orientation '+turn)
    }
    report('WX_HOLD '+turn)
}
async function frame(name) {
    const out=document.createElement('canvas')
    out.width=held ? stage.height : stage.width
    out.height=held ? stage.width : stage.height
    const ctx=out.getContext('2d')
    if (held===1) ctx.setTransform(0,-1,1,0,0,stage.width)
    if (held===-1) ctx.setTransform(0,1,-1,0,stage.height,0)
    ctx.drawImage(stage,0,0)
    if (clearColor) {
        const pixel=ctx.getImageData(out.width>>1,out.height>>1,1,1).data
        if (pixel[3]<250 || clearColor.some((v,i)=>Math.abs(pixel[i]-v)>4))
            throw Error('Unexpected empty scene background '+name+' '+pixel)
    } else if (!ctx.getImageData(0,0,out.width,out.height).data.some((n,i)=>i%4!==3 && n>40)) throw Error('Blank frame '+name)
    const body=await new Promise(resolve=>out.toBlob(resolve))
    if (!body || !(await request('/__snapshot/'+name,{method:'POST',body})).ok) throw Error('Cannot capture '+name)
    report('WX_FRAME '+name)
}

async function tap(step) {
    const duration=pressDuration(step)
    const [clientX,clientY] = resolveTap(step,messages.join('\n'),windowWidth,windowHeight)
    const point = {identifier:1,clientX,clientY,pageX:clientX,pageY:clientY,screenX:clientX,screenY:clientY}
    await delay(300)
    handlers.start({changedTouches:[point],touches:[point],timeStamp:performance.now()})
    if (step.drop) {
        const [u,v] = resolveTap({target:step.drop},messages.join('\n'),windowWidth,windowHeight)
        for (let i=1;i<=6;i++) {
            await delay(60)
            const x=clientX+(u-clientX)*i/6, y=clientY+(v-clientY)*i/6
            Object.assign(point,{clientX:x,pageX:x,screenX:x,clientY:y,pageY:y,screenY:y})
            handlers.move({changedTouches:[point],touches:[point],timeStamp:performance.now()})
        }
    }
    await delay(duration || 80)
    handlers.end({changedTouches:[point],touches:[],timeStamp:performance.now()})
}

async function play() {
    const pack = await (await request('godot.zip')).arrayBuffer()
    window.wx = {
        getSystemInfoSync:metrics, getWindowInfo:metrics,
        getMenuButtonBoundingClientRect:()=>capsule,
        onWindowResize:fn=>handlers.resize.add(fn), offWindowResize:fn=>handlers.resize.delete(fn),
        getUserCryptoManager:()=>({getRandomValues({length,success}) {
            const bytes = secureRandom(new Uint8Array(length))
            setTimeout(()=>success({randomValues:bytes.buffer}),0)
        }}),
        createCanvas:()=>document.createElement('canvas'), createImage:()=>new Image(),
        onShow:fn=>handlers.show.add(fn), onHide:fn=>handlers.hide.add(fn), onError(){},
        offShow:fn=>handlers.show.delete(fn), offHide:fn=>handlers.hide.delete(fn),
        getStorageSync:key=>storage.get(key) || '',setStorageSync:(key,v)=>storage.set(key,v),
        onTouchStart:fn=>handlers.start=fn, onTouchEnd:fn=>handlers.end=fn,
        onTouchMove:fn=>handlers.move=fn, onTouchCancel:fn=>handlers.cancel=fn,
        loadSubpackage({name,success,fail}) {
            if (name !== 'engine' || !GameGlobal.LinGame) return fail(Error(name))
            success()
        },
        getFileSystemManager:()=>({readFileSync(name) {
            if (name !== 'engine/godot.zip') throw Error(name)
            return pack
        }})
    }
    const {clearColor:background,steps,wechat_frames:frames=[],wechat_pause:pause,wechat_resize:resize,device,updates,auto_rotate,wechat_hold_before:holds} = await (await request('touch.json')).json()
    if (auto_rotate) {
        phone(390,844,2)
        accelerometer()
        if (!device && !updates) GameGlobal.canvas.getContext=(type,attrs)=>stage.getContext(type,{...attrs,preserveDrawingBuffer:true})
    }
    const qa = device && (await import('./wechat_device.js')).prepare(window.wx)
    const ota = updates && await (await import('./wechat_updates.js')).prepare(window.wx,request,updates,fail)
    await import('./game.js')
    await waitFor('LIN_GAME_DRAWN')
    clearColor=background
    if (auto_rotate) {
        // DevTools and phones without access can start with no gravity events.
        // The first usable frame must already match the actual window.
        await hold(0,true)
        sampling=true
        await hold(1)
    }
    if (ota) {
        await ota({report,messages,waitFor,flush:()=>pending})
        return
    }
    if (qa) {
        await qa({device, tap, pauseAndResume, report, messages, waitFor, hold:auto_rotate ? hold : null, flush:()=>pending})
        return
    }
    if (auto_rotate) {
        await frame('left')
        await hold(0)
        await frame('portrait')
        await hold(-1)
        await frame('right')
        await hold(1)
    }
    if (resize) {
        if (handlers.resize.size !== 1) throw Error('Expected one resize listener')
        windowWidth=resize.width
        windowHeight=resize.height
        pixelRatio=resize.dpr
        safeArea={left:20,top:8,right:windowWidth-16,bottom:windowHeight-12}
        capsule={left:windowWidth-100,top:12,width:88,height:30}
        if (auto_rotate) phone(resize.height,resize.width,resize.dpr)
        const start=messages.length
        for (const fn of handlers.resize) fn({size:metrics()})
        const w=windowWidth*pixelRatio,h=windowHeight*pixelRatio
        for (let i=0;i<120;i++) {
            if (messages.slice(start).some(line=>line.startsWith('UI_TARGET ') && line.endsWith(' '+w+' '+h))) break
            await delay(50)
        }
        const rect=GameGlobal.__adapter.canvas.getBoundingClientRect()
        if (rect.width!==windowWidth || rect.height!==windowHeight || stage.width!==w || stage.height!==h ||
            !messages.slice(start).some(line=>line.startsWith('UI_TARGET ') && line.endsWith(' '+w+' '+h))) throw Error('Window resize did not reach gameplay')
        // 控件坐标来自重排后的真实场景。旧布局的按钮即使只越界一帧，也不能交给触控脚本。
        const targets = messages.slice(start).filter(line=>line.startsWith('UI_TARGET ') && line.endsWith(' '+w+' '+h))
        for (const entry of targets) {
            const [,name,x,y] = entry.split(' ')
            if (!(Number(x)>=0 && Number(x)<w && Number(y)>=0 && Number(y)<h)) throw Error('Target outside resized canvas '+name+' '+entry)
        }
        report('WX_RESIZED '+w+'x'+h)
    }
    if (!pause) await pauseAndResume()
    let lastAction=0
    for (const step of steps) {
        if (typeof step === 'string') {
            if (auto_rotate && frames.includes(step)) {
                if (!/^[a-z0-9_]+$/.test(step)) throw Error('Invalid snapshot ID')
                await delay(100)
                await frame(step)
            }
            if (step === pause?.after) await pauseAndResume()
            continue
        }
        if (Number.isInteger(step)) { await delay(step); continue }
        if (step.wait) { await waitFor(step.wait,lastAction); continue }
        if (auto_rotate && Number.isInteger(holds?.[step.target])) await hold(holds[step.target])
        lastAction=messages.length
        await tap(step)
    }
    await delay(450)
    report('WX_GAME_DONE')
}
play().catch(fail)
