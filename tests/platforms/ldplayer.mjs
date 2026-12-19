import { pressDuration, resolveTap } from './touch.mjs'
import { targetReady } from './android_window.mjs'
// Run against the explicitly selected LDPlayer instance with no ADB bridge.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {read,write,exists,json,digest,sha,run} from '../../tools/shared/host.mjs'

const [id,src,base,target,index,mode] = process.argv.slice(2)
const dir = process.env.LDPLAYER_HOME || 'C:/leidian/LDPlayer14'
const abi = target==='aarch64-android'?'arm64-v8a':'x86_64'
const out = base+'/ldplayer'
const pkg = json(src+'/game.json').android_id
const device = (...args)=>run(dir+'/ld.exe',['-s',index,...args],{timeout:45000}).replaceAll('\r','').trim()
const ctl = (action,...args)=>run(dir+'/ldconsole.exe',[action,'--index',index,...args],{timeout:45000}).trim()
async function wait(fn,msg,seconds=25) {
    const end = Date.now()+seconds*1000
    while (Date.now()<end) {
        const result = fn()
        if (result) return result
        await delay(250)
    }
    throw Error(msg)
}
function installed(name) {
    const location = device('pm','path',name)
    if (!/^package:\/[\w./=+~-]+\/base\.apk$/.test(location)) return ''
    return device('sha256sum',location.slice(8)).split(/\s/)[0]
}
async function install(name,smoke) {
    const apk = path.resolve(base,'packages/fixed/'+id+'_'+abi.replace('-','_')+(smoke?'_smoke':'')+'.apk')
    const hash = digest(apk), prior = installed(name)
    device('am','force-stop',name)
    if (hash!==prior) {
        for (let i=0;i<3;i++) {
            ctl('installapp','--filename',apk)
            try { await wait(()=>installed(name)===hash,'Installation failed: '+apk,12); break }
            catch(e) {if (i===2) throw e}
        }
        await delay(1200)
    }
    assert(device('dumpsys','package',name).includes('primaryCpuAbi='+abi),'Incorrect CPU ABI')
    return {hash,prior}
}
let since, pid
function logs() {
    const lines = device('logcat','-d',...(pid ? ['--pid='+pid] : []),'-t','1600','-s','godot:I').split('\n').filter(s=>s.slice(0,18)>=since && /\bgodot\s*:/.test(s))
    pid ||= lines.findLast(s=>/LIN_GAME_READY|_INIT_FAILED/.test(s))?.split(/\s+/)[2]
    return lines.filter(s=>!pid || s.split(/\s+/)[2]===pid).join('\n')
}
async function launch(name,marker,file) {
    since = device('date','+%m-%d_%H:%M:%S.%3N').replace('_',' ')
    pid = null
    device('am','start','-n',name+'/com.godot.game.GodotAppLauncher')
    const text = await wait(()=>{
        const data = logs()
        write(file,data+'\n')
        return (data.includes(marker) || /_INIT_FAILED|_RESULT FAIL/.test(data)) && data
    },'Missing '+marker,40)
    assert(text.includes(marker) && !/ERROR:|CHECK_FAILED|_INIT_FAILED/.test(text),text)
    return text
}
function foreground() {
    const check = s=>s.split('\n').some(line=>line.includes('mCurrentFocus=') && line.includes(pkg+'/'))
    assert(check(device('dumpsys','window','windows')) || check(device('dumpsys','window')), 'Game not in foreground')
}
function capture(file) {
    foreground()
    const remote = '/sdcard/Download/lin-game-'+randomUUID()+'.png'
    device('screencap','-p',remote)
    try {
        const hash = device('sha256sum',remote).split(/\s/)[0]
        for (let i=0;i<5;i++) {
            const data = Buffer.from(device('base64',remote),'base64')
            if (sha(data)!==hash) continue
            assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
            write(out+'/'+file+'.png',data)
            return [data.readUInt32BE(16),data.readUInt32BE(20)]
        }
        throw Error('Screenshot verification failed')
    } finally { device('rm',remote) }
}
async function play() {
    await install(pkg,false)
    await launch(pkg,'LIN_GAME_DRAWN',out+'/play.log')
    await delay(750)
    const [width,height] = capture('start')
    if (!exists(src+'/tests/touch.json')) return
    const settings = read(src+'/godot/project.godot')
    const w = +settings.match(/viewport_width=(\d+)/)[1], h = +settings.match(/viewport_height=(\d+)/)[1]
    const recipe = json(src+'/tests/touch.json')
    if (json(src+'/game.json').display?.orientation==='auto') {
        const first=recipe.steps.find(step=>step.target)
        if (first) await wait(()=>targetReady(logs(),first.target,width>height),'Missing coordinates for current window')
    } else assert.equal(width>height,w>h)
    for (const step of recipe.steps) {
        if (typeof step==='string') {assert(/^\w+$/.test(step)); capture(step)}
        else if (Number.isInteger(step)) await delay(step)
        else if (step.wait) await wait(()=>logs().includes(step.wait),'Missing acknowledgement '+step.wait)
        else {
            const [x,y] = resolveTap(step,logs(),width,height,w,h)
            const duration = pressDuration(step)
            foreground()
            if (duration) {
                device('input','swipe',String(x),String(y),String(x),String(y),String(duration))
            } else if (step.drop) {
                const [u,v] = resolveTap({target:step.drop},logs(),width,height,w,h)
                device('input','swipe',String(x),String(y),String(u),String(v),'360')
            } else device('input','tap',String(x),String(y))
            await delay(240)
        }
    }
    const transcript = await wait(()=>{
        const data = logs()
        write(out+'/play.log',data+'\n')
        const start = data.indexOf('LIN_GAME_DRAWN')
        if (start<0) return false
        const actions = data.slice(start)
        return (recipe.expect.every(item=>actions.includes(item)) || /ERROR:|success=false/.test(actions)) && data
    },'Missing touch acknowledgement, inspect '+out+'/play.log',10)
    // Initial profile selection occurs before input. Check the actions and
    // the strictly increasing hot-switch timeline only after the first frame.
    assert(transcript.includes('LIN_GAME_DRAWN'), 'Lost first-frame log')
    const text = transcript.slice(transcript.indexOf('LIN_GAME_DRAWN'))
    assert(recipe.expect.every(item=>text.includes(item)) && !/ERROR:|success=false/.test(text),text)
    if (recipe.timeline) {
        const ticks = [...text.matchAll(new RegExp(recipe.timeline,'g'))].map(m=>+m[1])
        assert(ticks.length>=2 && ticks.every((n,i)=>!i || n>ticks[i-1]))
    }
    console.log('PASS touch',id,abi)
    device('am','force-stop',pkg)
    await launch(pkg,'LIN_GAME_DRAWN',out+'/ready.log')
}
async function smoke() {
    const name = pkg+'.smoke'
    const {hash,prior} = await install(name,true)
    try {
        const text = await launch(name,'_RESULT PASS',out+'/smoke.log')
        assert(text.includes('LIN_GAME_READY game='+id+' target='+target+' mode=lbc') && text.includes('code=true'), text)
        console.log(text.split('\n').find(s=>s.includes('_RESULT PASS')))
    } finally {
        if (!prior && installed(name)===hash) {
            const result = device('pm','uninstall',name)
            if (!result.includes('Success') && installed(name)===hash) ctl('uninstallapp','--packagename',name)
            await wait(()=>!installed(name),'Disposable smoke package still installed')
        }
    }
}
assert(/^\d+$/.test(index) && /^[a-z][a-z0-9_.]+$/.test(pkg))
if (ctl('isrunning').toLowerCase()!=='running') ctl('launch')
await wait(()=>{
    try { return device('getprop','sys.boot_completed')==='1' }
    catch (error) {
        // During a cold boot ldconsole returns before ld.exe can address the instance.
        if (/not found emulator|device offline/i.test(error.message)) return false
        throw error
    }
},'LDPlayer boot timed out',90)
if (mode!=='play') await smoke()
if (mode!=='smoke') await play()
