import { resolveTap } from './touch.mjs'
import { focusedGame, gameBounds, targetReady, rotationTrace } from './android_window.mjs'
// Explicit opt-in only. Target a single serial, never guess a connected device.
// The QA app owns a separate package. Don't clear storage or capture user screens.
import assert from 'node:assert/strict'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {checkGameElf} from './elf_check.mjs'
import {readZip} from '../../tools/shared/archive.mjs'
import {digest,exists,json,read,run,save,sha,spec,write} from '../../tools/shared/host.mjs'

const args=process.argv.length>2 ? process.argv.slice(2) : (process.env.LIN_ARGS||'').trim().split(/\s+/)
const [id,serial,...options]=args
const flag=options.includes('--emulator'), rotation=options.includes('--rotation')
assert(args.length>=2 && /^[a-z][a-z0-9_]{0,47}$/.test(id) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(serial) && options.length===Number(flag)+Number(rotation),
    'Usage: just test-device <game> <USB serial> [--emulator] [--rotation]')
const src=(exists('examples/'+id+'/game.json')?'examples/':'games/')+id
const cfg=json(src+'/game.json'), recipe=json(src+'/tests/device.json')
if (rotation) assert.equal(cfg.display?.orientation,'auto','Rotation QA needs an auto project')
const pkg=cfg.android_id+'.device'
assert(/^[a-z][a-z_0-9]*(?:\.[a-z][a-z_0-9]*)+\.device$/.test(pkg))
const root='bin/games/'+id+'/device/'+(flag?'ldplayer/':'')+'android_aarch64'
const apk=root+'/packages/fixed/'+id+'_arm64_v8a.apk'
const out=root+(rotation ? '/qa/rotation' : '/qa')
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
assert.equal(virtual,flag,'Serial and expected USB/emulator mode differ')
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
const foreground=()=>focusedGame(shell('dumpsys','window','displays'),pkg)
async function tap(step,logs) {
    const point=await wait(()=>{
        const display=foreground()
        const landscape=cfg.display?.orientation==='auto' ? display.width>display.height : w>h
        const bounds=gameBounds(display,shell('dumpsys','window','windows'),landscape)
        if (!bounds) return null
        const [left,top,right,bottom]=bounds
        const log=logs()
        if (step.target && !targetReady(log,step.target,landscape)) return null
        const [x,y]=resolveTap(step,log,right-left,bottom-top,w,h)
        assert.deepEqual(foreground(),display,'QA window changed before tap. No input sent.')
        return [left+x,top+y]
    },'Android display and game bounds did not settle in the project orientation',5000)
    shell('input','tap',...point.map(String))
}
const launch=()=>shell('am','start','-W','-n',pkg+'/com.godot.game.GodotAppLauncher')
const report={kind:virtual?'emulator':'usb',apk_sha256:digest(apk),start:new Date().toISOString(),game:id,
    package:pkg,lin:identity.lin,previous_install:shell('pm','list','packages',pkg).split('\n').includes('package:'+pkg)}
save(out+'/result.json',{...report,status:'incomplete'})
async function wait(fn,reason,timeout=18000) {
    const end=Date.now()+timeout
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
        const lines=text.split('\n').filter(line=>/LIN_GAME_|DEVICE_|UI_LAYOUT |UI_TARGET |ERROR:|FATAL EXCEPTION|Fatal signal/i.test(line) ||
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
    if (rotation) return {pid,logs,before}
    await tap(recipe.tap,logs)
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
if (rotation) {
    const stable=await wait(()=>rotationTrace(first.logs(),0).at(-1),'No completed layout')
    console.log('Rotate the device and return to the original orientation. No touches will be injected.')
    const changes=await wait(()=>{
        const current=shell('pidof',pkg,'||','true')
        if (!current) {
            const installed=shell('pm','list','packages',pkg).split('\n').includes('package:'+pkg)
            throw Error(installed ? 'QA game stopped during rotation' : 'QA app was uninstalled during rotation')
        }
        assert.equal(current,first.pid,'Process restarted during rotation')
        const log=first.logs()
        assert.equal(log.split('LIN_GAME_READY game='+id+' ').length,2,'Game was reinitialized during rotation')
        const sequence=rotationTrace(log,stable.version)
        return sequence.length>=3 && sequence
    },'No round trip between portrait and landscape',150000)
    foreground()
    save(out+'/result.json',{...report,status:'passed',initialSave:first.before,changes,finish:new Date().toISOString()})
    console.log('PASS same-process rotation',JSON.stringify(changes))
    process.exit(0)
}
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
    await tap(recipe.resume_tap,first.logs)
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
