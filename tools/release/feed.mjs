// Assemble an offline static CDN directory. Only authenticated runtime bytes enter it.
// Serve the immutable subdirectory first, then replace current.json without caching it.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createPublicKey,verify} from 'node:crypto'
import {root,inside,exists,json,files,sha,spec,temporary,write} from '../shared/host.mjs'
import {verifySelection} from './selection.mjs'

const hex = /^[0-9a-f]{64}$/
const version = s=>/^(?:0|[1-9]\d{0,9})$/.test(s) && Number(s)<=2147483647
const id = /^[a-z][a-z_0-9]{0,47}$/
const target = /^(?:x86_64-(?:linux|windows|android)|aarch64-(?:android|ios|macos)|wasm32-none)$/
const data = (dir,name,max)=>{
    const file=inside(dir,path.resolve(dir,name))
    const stat=fs.statSync(file)
    assert(stat.isFile() && stat.size>0 && stat.size<=max,'Invalid length: '+name)
    return fs.readFileSync(file)
}
function checkAssets(assets) {
    const heights=new Map()
    const visit=(name,level)=>{
        assert(typeof name==='string' && level<16 && Object.hasOwn(assets,name),'Unknown dependency or excessive depth: '+name)
        if (heights.has(name)) {
            assert(heights.get(name)>0,'Cyclic dependency at '+name)
            return heights.get(name)
        }
        heights.set(name,0)
        const deps=Object.hasOwn(assets[name],'dependencies') ? assets[name].dependencies : []
        assert(Array.isArray(deps) && deps.length<=8 && new Set(deps).size===deps.length,'Invalid dependencies: '+name)
        const height=1+Math.max(0,...deps.map(dep=>visit(dep,level+1)))
        assert(height<=16,'Dependency depth exceeds 16')
        heights.set(name,height)
        return height
    }
    for(const key of Object.keys(assets)) visit(key,0)
}

export function checkManifest(folder,identity,pem,limit=Infinity) {
    const raw=data(folder,'manifest.json',1048576)
    const sig=data(folder,'manifest.sig',256)
    const key=createPublicKey(pem)
    assert(key.asymmetricKeyType==='rsa' && key.asymmetricKeyDetails.modulusLength===2048 && sig.length===256 && verify('sha256',raw,key,sig),'Invalid catalog signature')
    const manifest=JSON.parse(raw)
    for (const [k,v] of Object.entries(identity)) assert.equal(manifest[k],v,'Fixed identity differs: '+k)
    const {patches,profiles,assets}=manifest
    for (const table of [patches,profiles,assets]) assert(table && typeof table==='object' && !Array.isArray(table))
    assert(Object.keys(patches).length<=255 && Object.keys(profiles).length<=256 && Object.keys(assets).length<=2048)
    if (identity.mode==='preset') assert.equal(Object.keys(patches).length,0)
    assert.equal(profiles['0']?.patch,0,'Fixed profile required')
    for (const [name,profile] of Object.entries(profiles)) {
        assert(version(name) && Number.isInteger(profile.patch) && (profile.patch===0 || Object.hasOwn(patches,profile.patch)),'Invalid profile '+name)
        assert(profile.data.startsWith('config/') && Object.hasOwn(assets,profile.data),'Unknown config '+profile.data)
    }
    checkAssets(assets)
    const payloads=new Map([['manifest.json',raw],['manifest.sig',sig]])
    const expected={'packages/manifest.json':raw,'packages/manifest.sig':sig}
    let size=0
    for (const [table,code] of [[assets,false],[patches,true]]) for(const [name,row] of Object.entries(table)) {
        if (code) {
            assert(version(name) && name!=='0' && row.file==='hot/v'+name.padStart(4,'0')+'/game.lbc','Invalid patch path')
            assert(Number.isSafeInteger(row.functions) && row.functions>=1 && row.functions<=65535)
        } else {
            const [group,...rest]=name.split('/')
            assert(name.length<=256 && rest.length && rest.every(s=>/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),'Invalid asset name: '+name)
            const ext={config:['json'],localization:['json'],textures:['jpg','png','webp'],audio:['wav']}
            assert(Object.hasOwn(ext,group) && ext[group].some(s=>row.file===name+'.'+s),'Invalid asset path: '+name)
        }
        const rel=(code?'':'resources/')+row.file
        assert(!payloads.has(rel),'Repeated file '+rel)
        assert(Number.isInteger(row.size) && row.size>0 && size+row.size<=limit,'Invalid size or release exceeds download budget: '+name)
        const body=data(folder,rel,code?1048576:16777216)
        assert(body.length===row.size && hex.test(row.sha256) && sha(body)===row.sha256,'Damaged payload: '+rel)
        size+=body.length
        payloads.set(rel,body)
        expected['packages/'+rel+(code?'':'.bin')]=body
    }
    assert.deepEqual([...files(folder+'/hot')].map(([n])=>'hot/'+n).filter(n=>n.endsWith('.lbc')).sort(),
        [...payloads.keys()].filter(n=>n.endsWith('.lbc')).sort())
    return {manifest,expected,payloads,size}
}

export function checkFeed(base,identity,pem,{now=Date.now(),fresh=true}={}) {
    const feed=base+'/feed'
    const raw=data(feed,'current.json',4096)
    const pointer=JSON.parse(raw)
    assert(verifySelection(identity,pointer,pem),'Invalid release pointer')
    assert.equal(pointer.min_api,2,'Unsupported update runtime')
    if (fresh) assert(pointer.expires>now && pointer.issued<=now+300000,'Release pointer outside validity window')
    const folder=inside(feed,feed+'/updates/'+pointer.release)
    const {manifest,payloads,size}=checkManifest(folder,identity,pem,67108864)
    assert(sha(payloads.get('manifest.json'))===pointer.release && Object.hasOwn(manifest.profiles,pointer.version),'Mismatched release')
    assert.deepEqual([...files(folder)].map(([n])=>n).sort(),[...payloads.keys()].sort(),'Unexpected release files')
    return {raw,pointer,payloads,size}
}

function checkInstalled(folder,payloads) {
    assert.deepEqual([...files(folder)].map(([n])=>n).sort(),[...payloads.keys()].sort(),'Unexpected CDN files')
    for(const [name,body] of payloads) assert(data(folder,name,body.length).equals(body),'Damaged immutable release: '+name)
}

export function stageFeed(base,cdn=root+'/bin/dist/updates') {
    inside(root+'/bin',base)
    inside(root+'/bin',cdn)
    const identity=json(inside(base,base+'/identity.json'))
    assert(identity.schema===2 && identity.lin===spec.lin.version && id.test(identity.game) && id.test(identity.channel) &&
        target.test(identity.target) && hex.test(identity.build),'Invalid fixed identity')
    assert.equal(identity.mode,/wasm32|ios|macos/.test(identity.target)?'preset':'lbc')
    assert(identity.mode==='lbc' ? typeof identity.abi==='string' && hex.test(identity.abi) : identity.abi==='','Invalid ABI identifier')
    const pem=data(base,'public.txt',4096)
    const {raw,pointer,payloads,size}=checkFeed(base,identity,pem)
    const relative=[identity.game,identity.target,identity.channel,identity.build].join('/')
    const dir=inside(cdn,cdn+'/'+relative)
    const dest=inside(dir,dir+'/updates/'+pointer.release)
    const current=inside(dir,dir+'/current.json')
    const tmp=temporary(root+'/bin/cache','release_')
    const lock=root+'/bin/cache/'+sha(Buffer.from(path.resolve(dir).toLowerCase()))+'.lock'
    let locked=false
    try {
        fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
        locked=true
        if (exists(current)) {
            const prev=json(current)
            assert(verifySelection(identity,prev,pem),'The previous CDN pointer is damaged')
            assert(prev.issued<pointer.issued || (prev.issued===pointer.issued && prev.signature===pointer.signature),'Replay refused')
        }
        if (!exists(dest)) {
            const folder=tmp.dir+'/release'
            for (const [name,body] of payloads) write(inside(folder,folder+'/'+name),body)
            checkInstalled(folder,payloads)
            fs.mkdirSync(path.dirname(dest),{recursive:true})
            fs.renameSync(folder,dest)
        }
        checkInstalled(dest,payloads)
        // Keep the previous current.json until all blobs have been re-read.
        fs.writeFileSync(tmp.dir+'/current.json',raw,{flag:'wx'})
        fs.renameSync(tmp.dir+'/current.json',current)
        return {directory:dir,release:pointer.release,version:pointer.version,channel:identity.channel,
            issued:pointer.issued,expires:pointer.expires,rollout:pointer.rollout,files:payloads.size,bytes:size}
    } finally {
        if (locked) fs.unlinkSync(lock)
        tmp.close()
    }
}

if (import.meta.main) {
    const result=stageFeed(process.argv[2])
    console.log('PASS offline CDN staging',JSON.stringify(result))
}
