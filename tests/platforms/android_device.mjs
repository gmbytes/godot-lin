import { resolveTap } from './touch.mjs'
// Explicit opt-in only. Target a single serial, never guess a connected device.
// The QA app owns a separate package. Don't clear storage or capture user screens.
import assert from 'node:assert/strict'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {checkGameElf} from '../../tools/shared/elf.mjs'
import {readZip} from '../../tools/shared/archive.mjs'
import {digest,exists,json,read,run,save,sha,spec,write} from '../../tools/shared/host.mjs'

const args=process.argv.length>2 ? process.argv.slice(2) : (process.env.LIN_ARGS||'').trim().split(/\s+/)
const [id,serial,flag]=args
assert(args.length>=2 && args.length<=3 && /^[a-z][a-z0-9_]{0,47}$/.test(id) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(serial) && (!flag || flag==='--emulator'),
    'Usage: just test-device <game> <USB serial> [--emulator]')
const src=(exists('examples/'+id+'/game.json')?'examples/':'games/')+id
const cfg=json(src+'/game.json'), recipe=json(src+'/tests/device.json')
const pkg=cfg.android_id+'.device'
assert(/^[a-z][a-z_0-9]*(?:\.[a-z][a-z_0-9]*)+\.device$/.test(pkg))
const root='bin/games/'+id+'/device/'+(flag?'ldplayer/':'')+'android_aarch64'
const apk=root+'/packages/fixed/'+id+'_arm64_v8a.apk'
const out=root+'/qa'
assert(exists(apk) && read(root+'/source/src/_build.lin').includes('DeviceTest() -> Bool { true }'),
    'Run just device '+id+' -p android-arm64'+(flag?' --emulator':'')+' first')
const zip=readZip(apk)
const identity=JSON.parse(zip.get('assets/addons/godot_lin/identity.json').read())
const so=zip.get('lib/arm64-v8a/libgame.so').read()
assert(identity.lin===spec.lin.version && identity.game===id && identity.target==='aarch64-android' &&
    identity.build===sha(so),'Rebuild the ARM64 QA package for the current game and Lin version')
checkGameElf(so,identity.target)
const sdk=process.env.LIN_GAME_SDK || 'bin/deps/toolchains/android_sdk'
const exe=path.join(sdk,'platform-tools','adb.exe')
const adb=(...params)=>run(exe,['-s',serial,...params],{timeout:60000}).replaceAll('\r','').trim()
const shell=(...params)=>adb('shell',...params)
assert.equal(adb('get-state'),'device')
const virtual=serial.startsWith('emulator-') || shell('getprop','ro.kernel.qemu')==='1' || shell('getprop','ro.boot.qemu')==='1'
assert.equal(virtual,flag==='--emulator','Serial and expected USB/emulator mode differ')
if (!virtual) {
    // Some Windows ADB drivers return "unknown" for get-devpath, and some phones
    // hide sys.usb.state. The USB selector still identifies a single device.
    const usb = adb('get-devpath').startsWith('usb:') || shell('getprop','sys.usb.state').split(',').includes('adb')
    if (!usb) assert.equal(run(exe,['-d','get-serialno']).trim(),serial,'Select the attached USB device')
    assert(!/mShowingLockscreen=true|showing=true/.test(shell('dumpsys','window','policy')),'Unlock the test phone first')
}
assert(shell('getprop','ro.product.cpu.abilist').split(',').includes('arm64-v8a'))
const settings=read(src+'/godot/project.godot')
assert.equal(cfg.product || id,id)
const w=+settings.match(/viewport_width=(\d+)/)[1],h=+settings.match(/viewport_height=(\d+)/)[1]
assert(recipe.tap?.target || settings.includes('window/stretch/aspect="keep"'))
function tap(step,text) {
    // Android's wm size reports natural panel dimensions even after rotation.
    // Query the current display and the game window, keeping the reported axis order.
    const current=shell('dumpsys','window','displays').match(/\bcur=(\d+)x(\d+)/)
    assert(current,'No active Android display geometry')
    const [width,height]=current.slice(1).map(Number)
    assert.equal(width>height,w>h,'App orientation does not match the project')
    const frame=shell('dumpsys','window','windows').split(/\n\s*Window #\d+ /).find(v=>
        v.split('\n',1)[0].includes(pkg+'/') && /\bm?Frame=\[|\bframe=\[/.test(v))
    const match=frame?.match(/\b(?:mFrame|frame)=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
    const [left,top,right,bottom]=match?match.slice(1).map(Number):[0,0,width,height]
    assert(left<right && top<bottom && right<=width && bottom<=height,'Invalid app bounds')
    const [x,y]=resolveTap(step,text,right-left,bottom-top,w,h)
    foreground()
    shell('input','tap',String(left+x),String(top+y))
}
const focus=()=>shell('dumpsys','window').split('\n').some(s=>s.includes('mCurrentFocus=') && s.includes(pkg+'/'))
function foreground() { assert(focus(),'QA game lost focus. No further input sent.') }
const launch=()=>shell('am','start','-W','-n',pkg+'/com.godot.game.GodotAppLauncher')
const report={kind:virtual?'emulator':'usb',apk_sha256:digest(apk),start:new Date().toISOString(),game:id,
    package:pkg,lin:identity.lin,previous_install:shell('pm','list','packages',pkg).split('\n').includes('package:'+pkg)}
save(out+'/result.json',{...report,status:'incomplete'})
async function wait(fn,reason) {
    const end=Date.now()+18000
    do {
        const result=fn()
        if (result) return result
        await delay(250)
    } while (Date.now()<end)
    throw Error(reason)
}
console.log('Installing the ARM64 QA package',pkg,'on',report.kind)
assert.match(adb('install','-r',apk),/Success/)
assert(shell('dumpsys','package',pkg).includes('primaryCpuAbi=arm64-v8a'),'Incorrect CPU ABI')

async function start(round) {
    shell('am','force-stop',pkg)
    launch()
    const pid=await wait(()=>shell('pidof',pkg,'||','true'),'No game process')
    assert(/^\d+$/.test(pid))
    function logs() {
        const text=adb('logcat','-d','--pid='+pid,'-s','godot:I','AndroidRuntime:E')
        const lines=text.split('\n').filter(line=>/LIN_GAME_|DEVICE_|UI_TARGET |ERROR:|FATAL EXCEPTION|Fatal signal/i.test(line) ||
            (recipe.expect && line.includes(recipe.expect)) || (recipe.after && line.includes(recipe.after))).join('\n')
        write(out+'/start_'+round+'.log',lines+'\n')
        assert(!/ERROR:|FATAL EXCEPTION|Fatal signal/i.test(lines),lines)
        return lines
    }
    const drawn=await wait(()=>logs().includes('LIN_GAME_DRAWN game='+id+' target=aarch64-android'),'Missing Lin first frame')
    assert(drawn)
    await delay(600)
    foreground()
    const before=Number(logs().match(/DEVICE_RESTORE round=(\d+)/)?.[1])
    assert(Number.isSafeInteger(before),'No restore acknowledgement')
    console.log('Cold launch',round,'restored',before)
    tap(recipe.tap,logs())
    const cue=await wait(()=>logs().match(/DEVICE_TOUCH n=(\d+) voice=(\d+) active=(\w+) saved=(\w+) round=(\d+)/),'No touch response')
    assert.equal(Number(cue[1]),1)
    assert(Number(cue[2])>0 && cue[3]==='true' && cue[4]==='true',cue[0])
    assert.equal(Number(cue[5]),before+1)
    if (recipe.expect) await wait(()=>logs().includes(recipe.expect),'Expected in-game action not received')
    console.log(cue[0])
    await delay(1000)
    foreground()
    logs()
    return {pid,logs,before}
}
const first=await start(1)
shell('am','start','-W','-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
await wait(()=>first.logs().includes('DEVICE_LIFECYCLE hidden=true'),'Background signal missing')
await delay(1100)
launch()
assert.equal(shell('pidof',pkg),first.pid,'Process restarted instead of resuming')
await wait(()=>first.logs().includes('DEVICE_LIFECYCLE hidden=false resumes=1'),'Resume missing')
const states=[...first.logs().matchAll(/DEVICE_LIFECYCLE hidden=(true|false) resumes=(\d+) tick=(\d+) coins=(\d+)/g)].map(m=>m.slice(1))
assert.equal(states.length,2,JSON.stringify(states))
assert.deepEqual(states[0].slice(0,2),['true','0'])
assert.deepEqual(states[1],['false','1',...states[0].slice(2)])
console.log('PASS paused and resumed',...states[1].slice(2))
await delay(900)
foreground()
if (recipe.resume_tap && recipe.after) {
    tap(recipe.resume_tap,first.logs())
    await wait(()=>first.logs().split('hidden=false resumes=1').at(-1).includes(recipe.after),'No input after resume')
    foreground()
}
const second=await start(2)
assert.equal(second.before,first.before+1)
assert.notEqual(first.pid,second.pid)
save(out+'/result.json',{...report,status:'passed',saved:second.before,restored:[first.before,second.before],
    written:[first.before+1,second.before+1],lifecycle:states,
    touches:2,audio:'two active voice checks, audible playback requires confirmation',finish:new Date().toISOString()})
console.log('PASS',report.kind,'touch, active voice, persistence and resume')
