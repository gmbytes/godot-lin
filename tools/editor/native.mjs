// Optional native debugger for the Windows fixed package. No debugger downloads.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {engine,inside,json,root,write,read,slash} from '../shared/host.mjs'
import {paths} from './preview.mjs'

const [id,symbol='OnCommand',...extra]=(process.env.LIN_ARGS||'').trim().split(/\s+/)
paths(id)
const check=symbol==='--check'
const name=check?'OnCommand':symbol
assert(!extra.length && /^[A-Za-z_]\w*$/.test(name),'just native-debug <game> [function | --check]')
const programs=process.env.ProgramFiles || 'C:/Program Files'
const bundles=programs+'/JetBrains'
const candidates=process.env.LIN_LLDB ? [process.env.LIN_LLDB] : [
    ...['LLVM/bin/lldb.exe','Microsoft Visual Studio/2022/Community/VC/Tools/Llvm/x64/bin/lldb.exe'].map(file=>programs+'/'+file),
    ...(fs.existsSync(bundles)?fs.readdirSync(bundles).sort().reverse().map(dir=>bundles+'/'+dir+'/plugins/cidr-debugger/bin/lldb/win/x64/bin/lldb.exe'):[]),
    'lldb.exe'
]
const env={...process.env,LIN_ARGS:id,LIN_RELEASE_CHANNEL:'local',APPDATA:inside(root+'/bin',root+'/bin/editor/native_appdata/'+id)}
const options={windowsHide:true,encoding:'utf8',env,cwd:root}
const lldb=candidates.find(file=>spawnSync(file,['--version'],{...options,timeout:8000}).status===0)
assert(lldb,'Set LIN_LLDB to a working x64 lldb.exe')
const build=spawnSync(root+'/bin/tools/workspace.exe',['native-debug'],{...options,stdio:'inherit'})
assert.equal(build.status,0,'Fixed package build failed')
const out=inside(root+'/bin/games',root+'/bin/games/'+id+'/debug/native/windows_x86_64')
const dll=inside(out,out+'/project/addons/godot_lin/bin/game.dll')
const godot=engine.replace('_console.exe','.exe')
const map=new Map(json(out+'/source_map.json'))
const command=list=>list.flatMap(line=>['-o',line])
const inspect=spawnSync(lldb,['-x','-b',...command(['target modules lookup -v -n '+name,'disassemble -n '+name+' -c 48','quit']),dll],options)
const location=inspect.stdout.match(/LineEntry:.*?\): (.+\.lin):(\d+)/)
assert(inspect.status===0 && location && /\b1 match found\b/.test(inspect.stdout),'Expected a unique native Lin function: '+name)
const source=map.get(slash(location[1]).replace(/^\.\//,''))
assert(source && read(source).split('\n')[Number(location[2])-1]?.includes('fun '+name+'('),'Cannot map function to source')
console.log('Native function '+name+' at '+source+':'+location[2])
const commands=['breakpoint set -s game.dll -n '+name,'run']
// Lin emits stack-relative debug locations. For OnCommand the Windows ABI
// prologue saves four argument registers before LLDB can read those locations.
if(name==='OnCommand') {
    const inst=inspect.stdout.split('\n').filter(line=>/\s<\+\d+>:/.test(line))
    let count=0,index=0
    for(const line of inst) {
        if (/\b(call|j\w+|ret)\w*\s/.test(line)) break
        count++
        const store=line.match(/movq\s+%(rcx|rdx|r8|r9),\s*-0x[0-9a-f]+\(%rbp\)/i)
        if (store && store[1]===['rcx','rdx','r8','r9'][index]) index++
        if(index===4) break
    }
    if (index===4) commands.push('thread step-inst -c '+count)
    else if (check) throw Error('Unrecognized OnCommand prologue, cannot verify argument slots')
}
commands.push('thread backtrace -c 8','frame variable')
if (check) commands.push('process kill','quit')
const args=['-x',...(check?['-b']:[]),...command(commands),'--',godot,'--path',out+'/project']
if (check) args.push('--headless','--quit-after','30')
const proc=spawnSync(lldb,args,{...options,cwd:out+'/source',stdio:check?'pipe':'inherit',timeout:check?30000:undefined})
if(proc.error) throw proc.error
if (check) {
    const report=proc.stdout+proc.stderr
    write(out+'/lldb.log',report)
    assert.match(report,/stop reason = breakpoint/)
    assert.match(report,/frame #0: .*OnCommand\(.*op=0,/)
    assert.match(report,/frame #1: .*NotifyVM\(/)
    assert.match(report,/frame #2: .*HostNotification\(/)
    assert.match(report,/\(long long\) op = 0\b/)
    console.log('PASS Windows DLL, actual OnCommand -> NotifyVM -> HostNotification stack and initial op=0')
}
assert.equal(proc.status,0,'LLDB failed')
