// 独立验证实际发布目录，签名、组包和发布由 Lin 完成。
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createPublicKey,verify} from 'node:crypto'
import {inside,files,sha} from '../../tools/shared/host.mjs'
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
    const expected={'addons/godot_lin/packages/manifest.json':raw,'addons/godot_lin/packages/manifest.sig':sig}
    let size=0
    for (const [table,code] of [[assets,false],[patches,true]]) for(const [name,row] of Object.entries(table)) {
        if (code) {
            assert(version(name) && name!=='0' && row.file==='hot/v'+name.padStart(4,'0')+'/game.lbc','Invalid patch path')
            assert(Number.isSafeInteger(row.functions) && row.functions>=1 && row.functions<=65535)
        } else {
            const [group,...rest]=name.split('/')
            assert(name.length<=256 && rest.length && rest.every(s=>/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),'Invalid asset name: '+name)
            // Keep the independent verifier in sync with ValidAsset in the
            // runtime and the Lin release tool. Only generated tables use lcfg.
            const table=name.startsWith('config/generated/') && name!=='config/generated/catalog'
            const ext={config:table?['lcfg']:['json'],localization:['json'],textures:['jpg','png','webp'],audio:['wav']}
            assert(Object.hasOwn(ext,group) && ext[group].some(s=>row.file===name+'.'+s),'Invalid asset path: '+name)
        }
        const rel=(code?'':'resources/')+row.file
        assert(!payloads.has(rel),'Repeated file '+rel)
        assert(Number.isInteger(row.size) && row.size>0 && size+row.size<=limit,'Invalid size or release exceeds download budget: '+name)
        const body=data(folder,rel,code?1048576:16777216)
        assert(body.length===row.size && hex.test(row.sha256) && sha(body)===row.sha256,'Damaged payload: '+rel)
        size+=body.length
        payloads.set(rel,body)
        expected['addons/godot_lin/packages/'+rel+(code?'':'.bin')]=body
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
