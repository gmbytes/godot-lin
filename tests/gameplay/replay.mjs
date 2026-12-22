import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {read,write,save,run,json,exists,files,temporary,digest,spec} from '../../tools/shared/host.mjs'

const id=process.env.LIN_ARGS?.trim()
assert.match(id??'',/^[a-z][a-z0-9_]{0,47}$/,'Usage: just replay <game>')
const projects=['examples/'+id,'games/'+id].filter(p=>exists(p+'/game.json'))
assert.equal(projects.length,1,'Unknown or ambiguous game')
const dir=projects[0]
const recipe=json(dir+'/tests/replay.json')
const checks=recipe.expected.flat()
assert(checks.length && checks.every(Number.isSafeInteger))
const lin=path.resolve(process.argv[2])
const tmp=temporary('bin/games/'+id,'replay_')
try {
    const out=tmp.dir
    const put=(name,text)=>{assert(!exists(out+'/'+name),'Duplicate input '+name);write(out+'/'+name,text)}
    if(process.argv[3]) put('src/_fixture.lin',read(process.argv[3]))
    put('lin.toml','[package]\nlin="='+spec.lin.version+'"\nname="replay"\nversion="0.1.0"\nentry="src"\n[dependencies]\nrules={path="./rules"}\n')
    put('rules/lin.toml','[package]\nlin="='+spec.lin.version+'"\nname="rules"\nversion="0.1.0"\nentry="."\n')
    for (const [name,file] of files(process.env.LIN_LOGIC_SOURCES)) put('src/'+name,read(file))
    for (const [from,to] of [['game/rules','rules'],['tests/replay','src']]) {
        for (const [name,file] of files(dir+'/'+from)) {
            if (name.endsWith('.lin')) put(to+'/'+(to==='rules'?name.replace(/^game_/,''):name),read(file))
        }
    }
    run(lin,['build','--no-cache','--shared','--target','wasm32-none','-o','probe.wasm'],{cwd:out})
    const {instance}=await WebAssembly.instantiate(fs.readFileSync(out+'/probe.wasm'),{})
    const api=instance.exports
    for(let repeat=0;repeat<3;repeat++) {
        assert.equal(api.replay(),0,'WASM command/capacity check')
        assert.deepEqual(checks.map((_,i)=>Number(api.read_checkpoint(i))),checks)
    }
    put('src/main.lin','import std.strings\npub fun Main() -> I64 {\n    let status = Replay()\n    if status != 0 { Println(I64ToString(status as I64)); return 1 }\n    for i in 0..'+checks.length+' { Println(I64ToString(ReadCheckpoint(i as I32))) }\n    0\n}\n')
    run(lin,['build','--no-cache','-o','probe.exe'],{cwd:out})
    for(let repeat=0;repeat<3;repeat++) {
        const values=run(out+'/probe.exe',[]).trim().split(/\s+/).map(Number)
        assert.deepEqual(values,checks,'native replay')
    }
    const report={native:3,wasm:3,...recipe}
    if(process.argv[3]) report.fixture_sha256=digest(out+'/src/_fixture.lin')
    save('bin/reports/'+id+'_replay.json',report)
    console.log('PASS',id,recipe.expected.length,'checkpoints, native and WASM x3',checks.slice(-recipe.columns.length))
} finally {tmp.close()}
