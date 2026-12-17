// The standalone repository keeps game sources, its bootstrap and exact SDK pins.
// No remote lookup and no install scripts are executed during a preview.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {readZip} from '../shared/archive.mjs'

const managed=['framework','plugins','tools','tests','docs','sdk.just','godot_lin.code-workspace']
const current='framework.lock.json', previous='framework.previous.json'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const bytes=file=>fs.readFileSync(file)
const json=file=>JSON.parse(bytes(file))
const encoded=object=>JSON.stringify(object,null,2)+'\n'
const exists=fs.existsSync
const cwd=process.cwd()
function safe(root,rel) {
    assert(rel && !path.isAbsolute(rel) && !/[\\:\0]/.test(rel),rel)
    let file=root
    for (const part of rel.split('/')) {
        assert(part && part!=='.' && part!=='..' && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|lpt\d|com\d)(\.|$)/i.test(part),rel)
        file=path.join(file,part)
        assert(!fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink(),'Unmanaged link '+file)
    }
    return file
}
function put(file,data) {
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,data,{flag:'wx'})
}
export function checkVersion(v) {
    assert(typeof v==='string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}(-[a-z0-9]+)?$/.test(v),'Expected a version like 1.0.0')
}
function entriesOf(entries) {
    const names=new Set()
    let size=0
    const files=new Map()
    for(const [key,entry] of entries) {
        assert(managed.includes(key.split('/')[0]) && !names.has(key.toLowerCase()),'Invalid SDK entry '+key)
        names.add(key.toLowerCase())
        size+=entry.bytes
        assert(size<=256*1024*1024,'Oversized SDK')
        files.set(key,hash(entry.read()))
    }
    for (const name of managed) assert([...names].some(key=>key.split('/')[0]===name),'Missing '+name)
    return files
}
export function describe(version,archive,entries) {
    checkVersion(version)
    const files=entriesOf(entries)
    const spec=JSON.parse(entries.get('plugins/third-party/dependencies.json').read())
    const component=prefix=>hash([...files].filter(([name])=>name.startsWith(prefix+'/')).sort().map(([k,h])=>k+'\0'+h).join('\n'))
    return {schema:1,version,sha256:hash(bytes(archive)),files:files.size,lin:spec.lin.version,godot:spec.godot.version,
        components:{framework:component('framework'),tools:component('tools'),
            bindings:component('plugins/godot-lin-binding'),wechat:component('plugins/godot-lin-for-mini-game')}}
}
function load(lock) {
    checkVersion(lock.version)
    assert(lock.schema===1 && /^[a-f0-9]{64}$/.test(lock.sha256),'Bad SDK lock')
    const vendor=safe(cwd,'vendor/framework-'+lock.version+'.zip')
    const cache=safe(cwd,'bin/sdk/'+lock.sha256+'.zip')
    const archive=exists(vendor)?vendor:cache
    assert(exists(archive) && hash(bytes(archive))===lock.sha256,'Missing or modified SDK archive '+lock.version)
    const entries=readZip(archive)
    assert.deepEqual(describe(lock.version,archive,entries),lock,'SDK does not match lock')
    if (!exists(cache)) put(cache,bytes(archive))
    else assert.equal(hash(bytes(cache)),lock.sha256,'Bad local SDK cache')
    return {lock,entries,files:entriesOf(entries)}
}
function* tree(root,rel='',ignore=()=>false) {
    const file=rel?safe(root,rel):root
    if(!exists(file) || ignore(rel)) return
    if(fs.statSync(file).isDirectory()) {
        for(const name of fs.readdirSync(file).sort()) yield* tree(root,rel?rel+'/'+name:name,ignore)
    } else yield [rel,file]
}
function verify(kit) {
    const found=new Set()
    for(const key of managed) for(const [name,file] of tree(cwd,key)) {
        assert.equal(hash(bytes(file)),kit.files.get(name),'Local SDK modification: '+name)
        found.add(name)
    }
    return found.size===kit.files.size
}
function extract(kit,root) {
    for(const [name,entry] of kit.entries) put(safe(root,name),entry.read())
}
function call(dir,task,args=[],isolated=false) {
    const env={...process.env}
    if (isolated) {
        env.APPDATA=path.join(dir,'bin/test_appdata')
        env.LIN_RELEASE_CHANNEL='local'
        delete env.LIN_SIGNING_KEY
    }
    const r=spawnSync('just',['--justfile','sdk.just',task,...args],{stdio:'inherit',windowsHide:true,cwd:dir,env})
    if(r.error) throw r.error
    assert.equal(r.status,0,'Failed just '+task)
}
function changed(old,next) {
    const keys=new Set([...old.files.keys(),...next.files.keys()])
    return [...keys].sort().filter(k=>old.files.get(k)!==next.files.get(k))
}

function authored() {
    const selected=[]
    const gameFiles=new Map()
    const games=safe(cwd,'games')
    for(const id of fs.readdirSync(games)) {
        assert(/^[a-z][a-z_0-9]{0,47}$/.test(id),'Invalid game ID')
        const base=safe(games,id)
        if (!exists(safe(base,'game.json'))) continue
        selected.push(id)
        for(const [name,file] of tree(base,'',key=>/(^|\/)(\.godot|\.lin|\.git)(\/|$)|^godot\/(framework|packages|addons\/godot_lin)(\/|$)|export_credentials.cfg$/.test(key))) {
            gameFiles.set('games/'+id+'/'+name,hash(bytes(file)))
        }
    }
    assert(selected.length,'No game to verify')
    return {selected,gameFiles}
}

function regress(next,stage) {
    const before=authored()
    for(const [rel] of before.gameFiles) put(safe(stage,rel),bytes(safe(cwd,rel)))
    for(const name of ['.gitignore','.gitmodules','.gitattributes','README.md','LICENSE','justfile'])
        put(safe(stage,name),bytes(safe(cwd,name)))
    // Only verified setup archives can be reused. No signing key or save data is copied.
    const spec=json(safe(stage,'plugins/third-party/dependencies.json'))
    for (const url of [spec.lin.windows_url,spec.godot.windows_url]) {
        const file='bin/deps/downloads/'+path.basename(new URL(url).pathname)
        const src=safe(cwd,file)
        if (exists(src)) put(safe(stage,file),bytes(src))
    }
    call(stage,'setup',['--core'],true)
    for (const id of before.selected) {
        call(stage,'validate',[id],true)
        call(stage,'test',[id],true)
    }
    assert.deepEqual(authored(),before,'Game sources changed during upgrade')
    for (const [file,sum] of next.files) assert.equal(hash(bytes(safe(stage,file))),sum,'SDK changed during verification: '+file)
}

function commit(stage,backup,old,next) {
    // Retain every replaced path until the new lock has been published.
    const changes=[]
    const swap=(from,to)=>{
        fs.renameSync(from,to)
        changes.push([from,to])
    }
    const oldLock=safe(cwd,current)
    assert.deepEqual(json(oldLock),old.lock,'Lock changed during verification')
    assert(verify(old),'Restore the old SDK first')
    put(safe(stage,previous),encoded(old.lock))
    put(safe(stage,current),encoded(next.lock))
    try {
        for(const key of [...managed,previous,current]) {
            const path=safe(cwd,key)
            if (exists(path)) swap(path,safe(backup,key))
            swap(safe(stage,key),path)
        }
        assert(verify(next))
    } catch(error) {
        for(const [from,to] of changes.reverse()) fs.renameSync(to,from)
        throw error
    }
}

function change(old,next,apply) {
    const changes=changed(old,next)
    console.log('SDK '+old.lock.version+' -> '+next.lock.version+' ('+changes.length+' changed files)')
    for(const name of changes) console.log((!next.files.has(name)?'- ':!old.files.has(name)?'+ ':'~ ')+name)
    if (!apply || old.lock.sha256===next.lock.sha256 && old.lock.version===next.lock.version) return
    assert(verify(old),'Run just setup to restore missing SDK files first')
    const base=safe(cwd,'bin/sdk')
    const temp=fs.mkdtempSync(path.join(base,'candidate_'))
    const stage=safe(temp,'stage'),backup=safe(temp,'backup')
    fs.mkdirSync(backup)
    try {
        extract(next,stage)
        regress(next,stage)
        commit(stage,backup,old,next)
    } catch (err) {
        if (fs.readdirSync(backup).length) {
            console.error('Recovery files retained in '+backup)
            throw err
        }
        fs.rmSync(safe(base,path.basename(temp)),{recursive:true,force:true,maxRetries:4})
        throw err
    }
    fs.rmSync(safe(base,path.basename(temp)),{recursive:true,force:true,maxRetries:4})
    console.log('PASS SDK switch verified; run just setup to refresh editor indexes')
}

function main() {
    const [cmd,...pass]=process.argv.slice(2)
    const args=(process.env.SDK_ARGS||'').split(/\s+/).filter(Boolean)
    const lock=json(safe(cwd,current))
    const old=load(lock)
    if (cmd==='exec') {
        assert(verify(old),'Run just setup to restore the locked SDK')
        // VS Code and workspace tasks may include the id that the wrapper supplies.
        if (pass.length===2 && args[0]===pass[1]) args.shift()
        return call(cwd,pass[0],[...pass.slice(1),...args])
    }
    const busy=safe(cwd,'bin/sdk/change.lock')
    put(busy,String(process.pid))
    try {
        if(cmd==='setup') {
            if (!verify(old)) {
                for(const [name,entry] of old.entries) {
                    const file=safe(cwd,name)
                    if (!exists(file)) put(file,entry.read())
                }
            }
            assert(verify(old))
            call(cwd,'setup',args)
        } else {
            const apply=args.at(-1)==='--apply'
            if (apply) args.pop()
            assert(cmd==='upgrade' || cmd==='rollback')
            assert.equal(args.length,cmd==='upgrade'?1:0,'Supply a version and optionally --apply')
            if (cmd==='upgrade') checkVersion(args[0])
            const target=json(safe(cwd,cmd==='upgrade'?'vendor/framework-'+args[0]+'.json':previous))
            if (cmd==='upgrade') assert.equal(target.version,args[0])
            change(old,load(target),apply)
        }
    } finally { fs.unlinkSync(busy) }
}

if (import.meta.main) main()
