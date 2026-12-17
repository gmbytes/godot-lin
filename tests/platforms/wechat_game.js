// 仅由本机测试页加载。保留导出的 game.js 和两个 WASM，用 Chrome 提供 WebGL。
const stage = document.getElementById('canvas')
const {width:windowWidth,height:windowHeight} = stage
const metrics = () => ({windowWidth,windowHeight,pixelRatio:1,platform:'devtools'})
const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
const handlers = {show:new Set(),hide:new Set()}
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

async function waitFor(text) {
    for (let i=0;i<400;i++) {
        if (messages.some(line=>line.includes(text))) return
        await delay(100)
    }
    throw Error('Missing '+text)
}

async function tap([clientX,clientY]) {
    const point = {identifier:1,clientX,clientY,pageX:clientX,pageY:clientY,screenX:clientX,screenY:clientY}
    await delay(300)
    handlers.start({changedTouches:[point],touches:[point],timeStamp:performance.now()})
    await delay(80)
    handlers.end({changedTouches:[point],touches:[],timeStamp:performance.now()})
}

async function play() {
    const pack = await (await request('godot.zip')).arrayBuffer()
    window.wx = {
        getSystemInfoSync:metrics, getWindowInfo:metrics,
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
    const {steps,wechat_pause:pause,device,updates} = await (await request('touch.json')).json()
    const qa = device && (await import('./wechat_device.js')).prepare(window.wx)
    const ota = updates && await (await import('./wechat_updates.js')).prepare(window.wx,request,updates,fail)
    await import('./game.js')
    await waitFor('LIN_GAME_DRAWN')
    if (ota) {
        await ota({report,messages,waitFor,flush:()=>pending})
        return
    }
    if (qa) {
        await qa({device, tap, pauseAndResume, report, messages, waitFor, flush:()=>pending})
        return
    }
    if (!pause) await pauseAndResume()
    for (const step of steps) {
        if (typeof step === 'string') {
            if (step === pause?.after) await pauseAndResume()
            continue
        }
        if (Number.isInteger(step)) { await delay(step); continue }
        if (step.wait) { await waitFor(step.wait); continue }
        await tap(step)
    }
    await delay(450)
    report('WX_GAME_DONE')
}
play().catch(fail)
