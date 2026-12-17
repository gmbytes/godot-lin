// A Darwin cross-link probe. No SDK, code signing or device run.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {spec,run,exists,inside,root,digest,save,temporary} from '../../shared/host.mjs'

const [id,platform,compiler,base] = process.argv.slice(2)
assert(['ios','macos'].includes(platform))
inside(root+'/bin/games',base)
const target = 'aarch64-'+platform
const minimum = platform==='ios'?'14.0':'11.0'
const env = {...process.env, LIN_GAME_APPLE_HOST:'1'}
function tool(name) {
    const local = (process.env.LIN_GAME_LLVM || 'C:/Programm/AndroidEnv/NDK/toolchains/llvm/prebuilt/windows-x86_64/bin')+'/'+name+'.exe'
    return exists(local)?local:name
}
function linker() {
    if (process.env.LIN_GAME_LLD) return [process.env.LIN_GAME_LLD,'-flavor','darwin']
    const found = fs.globSync('stable-*/lib/rustlib/*/bin/rust-lld.exe',{cwd:os.homedir()+'/.rustup/toolchains'})
    if (found.length) return [path.join(os.homedir(),'.rustup/toolchains',found[0]),'-flavor','darwin']
    return ['ld64.lld']
}
function build(option,file) {
    run(path.resolve(compiler),['build','--no-cache','--target',target,option,'-o','../'+file],{cwd:base+'/source',env})
    return path.resolve(base,file)
}
const inspect = file=>run(tool('llvm-nm'),['-g',file])
const raw = build('--static','lin_raw.a')
const tmp = temporary(base,'link_')
try {
    const archive = tmp.dir+'/libgame.a', trial = tmp.dir+'/link_probe.dylib'
    run(tool('llvm-ar'),['x',raw,'lin_mod.o'],{cwd:tmp.dir})
    run(tool('llvm-ar'),['--format=darwin','rcs',archive,'lin_mod.o'],{cwd:tmp.dir})
    const imports = [...inspect(archive).matchAll(/^\s*U\s+(\S+)/gm)].map(m=>m[1]).sort()
    assert(imports.includes('_pthread_key_create') && !imports.some(s=>/lin_|hot_/.test(s)), 'Invalid imports')
    const [exe,...args] = linker()
    run(exe,[...args,'-dylib','-arch','arm64','-platform_version',platform,minimum,minimum,'-dead_strip',
        '-fatal_warnings','-undefined','dynamic_lookup','-u','_lin_godot_init',archive,'-o',trial])
    const symbols = inspect(trial)
    for (const sym of ['_lin_godot_init','_lin_game_entry']) assert(symbols.includes(' T '+sym),sym)
    const header = run(tool('llvm-objdump'),['--macho','--private-headers',trial])
    assert(header.includes('ARM64') && header.toLowerCase().includes('platform '+platform))
    const file = platform==='ios'?archive:build('--shared','libgame.dylib')
    assert(inspect(file).includes(' T _lin_godot_init'))
    const final = inside(base,base+'/packages/fixed/'+path.basename(file))
    fs.mkdirSync(path.dirname(final),{recursive:true})
    fs.copyFileSync(file,final)
    save(base+'/link_report.json',{game:id,target,lin:spec.lin.version,mode:'preset',platform_minimum:minimum,imports,
        entry:'lin_godot_init',sha256:digest(final),device_tested:false,xcode_exported:false})
    console.log('PASS',target,'Mach-O entry and static link')
} finally { tmp.close() }
