import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {generateKeyPairSync,sign} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {sdkPrefix,files,json,read,root,save,sha,spec,temporary,write} from '../tools/shared/host.mjs'
import {selection,verifySelection} from './release/selection.mjs'
import {checkFeed,checkManifest} from './release/feed.mjs'

// Disposable keys only. No production or local game credentials are needed.
const pair=generateKeyPairSync('rsa',{modulusLength:2048})
const pem=pair.publicKey.export({type:'spki',format:'pem'})
const proof=bytes=>sign('sha256',bytes,pair.privateKey)
const identity={
    schema:2,lin:spec.lin.version,game:'demo',channel:'qa',target:'wasm32-none',
    mode:'preset',abi:'',build:sha('game.wasm')
}
const file='resources/config/base.json'
const asset=Buffer.from('{"power":6}')
const defaults={LIN_RELEASE_COHORT:'pilot',LIN_RELEASE_ROLLOUT:'1500'}

function feed(t,mutate=()=>{},folder='checkout') {
    const tmp=temporary('bin/cache','feed_')
    t.after(()=>tmp.close())
    const checkout=tmp.dir+'/'+folder
    const base=checkout+'/bin/games/demo/channels/qa/web_wasm32'
    const directory=checkout+'/bin/dist/updates/demo/wasm32-none/qa/'+identity.build
    save(checkout+'/plugins/third-party/dependencies.json',spec)
    save(checkout+'/games/demo/game.json',{title:'Test',android_id:'org.demo',profiles:[{version:0,data:'base'}]})
    const entry={file:'config/base.json',sha256:sha(asset),size:asset.length}
    const profile={data:'config/base',patch:0,modules:[]}
    const catalog={...identity,assets:{'config/base':entry},profiles:{0:profile,1:profile},patches:{}}
    mutate(catalog)
    const raw=Buffer.from(JSON.stringify(catalog))
    const release=sha(raw), dir=base+'/feed/updates/'+release
    const choose=(version=1,previous=0,env=defaults)=>{
        const value=selection(identity,raw,version,previous,proof,env)
        save(base+'/feed/current.json',value)
        return value
    }
    save(base+'/identity.json',identity)
    write(base+'/public.txt',pem)
    write(dir+'/manifest.json',raw)
    write(dir+'/manifest.sig',proof(raw))
    write(dir+'/'+file,asset)
    const initial=choose()
    function stage() {
        const env={...process.env,LIN_ROOT:checkout,LIN_RELEASE_CHANNEL:'qa',LIN_ARGS:'demo -p web'}
        const result=spawnSync(root+'/bin/tools/workspace.exe',['stage-update'],{cwd:checkout,env,windowsHide:true,encoding:'utf8'})
        if(result.error) throw result.error
        if(result.status) throw Error(result.stdout+result.stderr)
        const pointer=json(directory+'/current.json')
        return {...pointer,directory,channel:'qa',files:[...files(directory+'/updates/'+pointer.release)].length}
    }
    return {base,dir,initial,choose,tmp:tmp.dir,stage}
}

test('signed feed stages only immutable bytes and publishes a fresh rollback',t=>{
    const {stage,base,choose,initial}=feed(t)
    const first=stage()
    assert.equal(first.rollout,1500)
    assert.equal(first.files,3)
    assert.equal(first.channel,'qa')
    assert.deepEqual(stage(),first)
    const current=first.directory+'/current.json'
    assert.deepEqual(json(current),initial)
    const dest=first.directory+'/updates/'+first.release
    assert.deepEqual([...files(dest)].map(([name])=>name).sort(),['manifest.json','manifest.sig',file])
    const inode=fs.statSync(dest+'/'+file,{bigint:true}).ino
    const rollback=choose(0,initial.issued,{LIN_RELEASE_ROLLOUT:'10000'})
    assert(rollback.issued>initial.issued)
    assert.equal(stage().version,0)
    assert.deepEqual(json(current),rollback)
    assert.equal(fs.statSync(dest+'/'+file,{bigint:true}).ino,inode)
    save(base+'/feed/current.json',initial)
    assert.throws(stage,/Replay refused/)
    assert.deepEqual(json(current),rollback)
})

test('offline staging reuses an immutable release under a long Windows checkout path',t=>{
    // 让版本目录和 current.json 都超过传统的 MAX_PATH，重复落盘时仍要识别原有文件。
    const {stage,base,initial,choose}=feed(t,undefined,'project_'+'nested_'.repeat(17))
    const first=stage()
    const current=first.directory+'/current.json'
    assert(path.resolve(current).length>260)
    assert.deepEqual(stage(),first)
    const rollback=choose(0,initial.issued)
    assert.equal(stage().version,0)
    save(base+'/feed/current.json',initial)
    assert.throws(stage,/Replay refused/)
    assert.deepEqual(json(current),rollback)
})

test('generated table data and its JSON catalog have distinct paths in both feed verifiers',t=>{
    const entry=file=>({file,size:asset.length,sha256:sha(asset)})
    const {base,dir,stage}=feed(t,m=>{
        m.assets['config/generated/catalog']=entry('config/generated/catalog.json')
        m.assets['config/generated/items']=entry('config/generated/items.lcfg')
    })
    write(dir+'/resources/config/generated/catalog.json',asset)
    write(dir+'/resources/config/generated/items.lcfg',asset)
    assert.equal(checkFeed(base,identity,pem).payloads.size,5)
    assert.equal(stage().files,5)
    for (const name of ['config/generated/items.json','config/generated/catalog.lcfg','config/items.lcfg','localization/items.lcfg']) {
        const bad=feed(t,m=>{m.assets[name.split('.')[0]]=entry(name)})
        assert.throws(()=>checkFeed(bad.base,identity,pem),/Invalid asset path/)
        assert.throws(bad.stage,/Invalid asset path/)
    }
})

test('a corrupt cache, tampered download or extra file cannot advance current.json',t=>{
    const {stage,base,dir,initial,choose}=feed(t)
    const first=stage()
    const current=first.directory+'/current.json'
    const latest=choose(0,initial.issued)
    write(dir+'/'+file,'corrupt')
    assert.throws(stage,/Damaged payload/)
    write(dir+'/'+file,asset)
    write(dir+'/unlisted.txt','not part of this update')
    assert.throws(stage,/Unexpected release files/)
    fs.unlinkSync(dir+'/unlisted.txt')
    const dest=first.directory+'/updates/'+latest.release
    write(dest+'/'+file,Buffer.alloc(asset.length))
    assert.throws(stage,/Damaged immutable release/)
    assert.deepEqual(json(current),initial)
    write(dest+'/'+file,asset)
    save(base+'/feed/current.json',{...latest,rollout:1})
    assert.throws(stage,/Invalid release pointer/)
    save(base+'/feed/current.json',{...latest,note:'unsigned'})
    assert.throws(stage,/Invalid release pointer/)
    write(dir+'/manifest.sig',Buffer.alloc(256))
    save(base+'/feed/current.json',latest)
    assert.throws(stage,/Invalid catalog signature/)
    assert.deepEqual(json(current),initial)
})

test('a signed catalog must still respect dependency, ABI, size and preset limits',t=>{
    for (const [mutate,error] of [
        [entry=>entry.dependencies=['config/base'],/Cyclic (asset )?dependency/],
        [entry=>entry.dependencies=['config/none'],/Unknown (asset )?dependency/],
        [entry=>entry.dependencies=['config/base','config/base'],/Invalid dependencies/],
        [entry=>entry.file='../config/base.json',/Invalid asset path/],
        [entry=>entry.size=67108865,/download budget/]
    ]) {
        const {stage}=feed(t,m=>mutate(m.assets['config/base']))
        assert.throws(stage,error)
    }
    assert.throws(feed(t,m=>m.abi='different').stage,/Fixed identity differs/)
    assert.throws(feed(t,m=>m.patches['1']={file:'hot/v0001/game.lbc'}).stage)
    const {dir}=feed(t)
    assert.throws(()=>checkManifest(dir,identity,pem,asset.length-1),/download budget/)
})

test('rollout, channel, issue time, expiry and version are authenticated',t=>{
    const {choose,base,initial}=feed(t)
    assert(verifySelection(identity,initial,pem))
    assert(!verifySelection({...identity,channel:'other'},initial,pem))
    assert(!verifySelection(identity,{...initial,version:0},pem))
    assert(!verifySelection(identity,{...initial,expires:initial.expires+1},pem))
    assert(!verifySelection(identity,{...initial,issued:initial.issued-1},pem))
    assert(!verifySelection(identity,{...initial,signature:initial.signature+'\n'},pem))
    assert.throws(()=>checkFeed(base,identity,pem,{now:initial.expires}),/validity window/)
    assert.throws(()=>checkFeed(base,identity,pem,{now:initial.issued-300001}),/validity window/)
    for (const env of [{LIN_RELEASE_COHORT:'bad|name'},{LIN_RELEASE_TTL:'0'},{LIN_RELEASE_TTL:'2592001'},
        {LIN_RELEASE_ROLLOUT:'10001'},{LIN_RELEASE_ROLLOUT:'2.5'}]) assert.throws(()=>choose(1,0,env))
    choose(2)
    assert.throws(()=>checkFeed(base,identity,pem),/Mismatched release/)
})

test('channel CLI accepts an external fixture key and refuses one in the project',t=>{
    const {tmp,base,dir,stage}=feed(t)
    const checkout=tmp+'/checkout'
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lin-test-sign-'))
    t.after(()=>fs.rmSync(temp,{force:true,recursive:true}))
    const outside=path.join(temp,'signing.pem')
    const secret=pair.privateKey.export({type:'pkcs8',format:'pem'})
    const invoke=(action,key)=>{
        const env={...process.env,...defaults,LIN_SIGNING_KEY:key,LIN_RELEASE_TTL:'3600',LIN_RELEASE_ISSUED_MS:'0'}
        env.LIN_TEST_RELEASE=path.relative(root,tmp).replaceAll('\\','/')
        env.LIN_TEST_ACTION=action
        const r=spawnSync(env.LIN,['test',sdkPrefix+'tools/workspace','-f','TestReleaseFixture','--no-cache'],
            {env,windowsHide:true,encoding:'utf8'})
        if (r.error) throw r.error
        return {status:r.status,stderr:r.stdout+r.stderr}
    }
    write(checkout+'/internal.pem',secret)
    write(outside,secret)
    assert.match(invoke('baseline',checkout+'/internal.pem').stderr,/outside this workspace/)
    assert.match(invoke('release','').stderr,/provisioned signing key/)
    fs.unlinkSync(base+'/public.txt')
    for (const action of ['baseline','verify','release']) {
        const result=invoke(action,outside)
        assert.equal(result.status,0,result.stderr)
    }
    // 老版 Godot 的 PKCS#1 私钥必须与同一把 PKCS#8 私钥产生相同的签名。
    const signed=fs.readFileSync(dir+'/manifest.sig')
    write(outside,pair.privateKey.export({type:'pkcs1',format:'pem'}))
    const legacy=invoke('release',outside)
    assert.equal(legacy.status,0,legacy.stderr)
    assert.deepEqual(fs.readFileSync(dir+'/manifest.sig'),signed)
    assert.equal(read(base+'/public.txt'),pem)
    // SignCatalog writes into the transaction folder. A successful publish moves
    // its pointer one level up, just as the Lin release command does.
    write(base+'/feed/current.json',read(base+'/feed/updates/current.json'))
    assert.equal(stage().rollout,1500)
    assert.equal(fs.existsSync(checkout+'/keys/dev_signing_key.pem'),false)
})
