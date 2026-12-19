// This module is copied only into client_probe. Chrome supplies WebGL and the
// local fixture server. Only the mini-game sees wx.request and its user FS.
function check(ok, message) {
    if (!ok) throw Error(message)
}
const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
async function until(predicate, name) {
    for (let i=0;i<140;i++) {
        if (predicate()) return
        await delay(90)
    }
    throw Error('Expected '+name)
}

// Persist the simulated file system across real reloads, including binary data.
// The game has no access to this database or to the localhost fetch function.
async function sandbox(wx) {
    const db = await new Promise((resolve,reject)=>{
        const open = indexedDB.open('wx-test',1)
        open.onupgradeneeded = () => open.result.createObjectStore('data')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => resolve(open.result)
    })
    const files = await new Promise((resolve,reject)=>{
        const read = db.transaction('data').objectStore('data').get('files')
        read.onsuccess = () => resolve(read.result || new Map())
        read.onerror = () => reject(read.error)
    })
    const fs = wx.getFileSystemManager()
    const readPack = fs.readFileSync
    const root='wxfile://fixture'
    const safe = name => {
        check(name.startsWith(root+'/lin/') && !name.includes('..'),'Unexpected sandbox path')
        return name
    }
    const parent = name => name.slice(0,name.lastIndexOf('/'))
    const file = name => {
        const data=files.get(safe(name))
        check(data instanceof ArrayBuffer,'Missing file '+name)
        return data
    }
    Object.assign(fs,{
        statSync(name) {
            check(files.has(safe(name)),'Not found')
            const dir=files.get(name)===null
            return {size:dir?0:file(name).byteLength,isDirectory:()=>dir,isFile:()=>!dir}
        },
        readFileSync(name,encoding,start=0,length) {
            if (name==='engine/godot.zip') return readPack(name)
            return file(name).slice(start,length==null?undefined:start+length)
        },
        mkdirSync(name, recursive) {
            check(recursive && !files.has(safe(name)),'Already exists')
            for (let dir=name;dir!==root;dir=parent(dir)) {
                check(!files.get(dir),'Directory is a file')
                files.set(dir,null)
            }
        },
        writeFileSync(name, bytes) {
            check(files.get(parent(safe(name)))===null && bytes instanceof ArrayBuffer,'Write outside directory')
            files.set(name,bytes.slice(0))
        },
        unlinkSync(name) { file(name); files.delete(name) },
        renameSync(from,to) {
            check(!files.has(safe(to)) && files.get(parent(to))===null,'Rename destination')
            files.set(to,file(from))
            files.delete(from)
        }
    })
    wx.env={USER_DATA_PATH:root}
    wx.getFileSystemManager=()=>fs
    return {
        names:()=>[...files.keys()].filter(name=>files.get(name)!==null),
        persist:()=>new Promise((resolve,reject)=>{
            const tx = db.transaction('data','readwrite')
            tx.oncomplete = () => {db.close(); resolve()}
            tx.onabort = () => reject(tx.error)
            tx.objectStore('data').put(files,'files')
        })
    }
}

export async function prepare(wx,request,feed,fail) {
    const pass=Number(sessionStorage.getItem('update-pass')||0)
    const fs=await sandbox(wx)
    const launched=[]
    const has = suffix => fs.names().some(n=>n.endsWith('/'+suffix))
    let pendingSeen=false
    const original = wx.getFileSystemManager().renameSync
    wx.getFileSystemManager().renameSync=(from,to)=>{
        original(from,to)
        if (to.endsWith('/pending.json')) pendingSeen=true
    }
    let misses=0
    wx.request = options => {
        const {url,method,dataType,responseType,timeout,success,fail:reject}=options
        let headers,aborted=false
        Promise.resolve().then(async()=>{
            check(method==='GET' && dataType==='other' && responseType==='arraybuffer' && timeout===15000,'Unexpected request')
            check(url.startsWith(feed.prefix),'Blocked nonfixture URL')
            const rel=url.slice(feed.prefix.length)
            check(rel==='current.json' || rel.startsWith('updates/'+feed.release+'/'),'Unexpected release')
            check(/^[0-9A-Za-z_./-]+$/.test(rel) && !rel.includes('..') && !rel.includes('.lbc'),'Unexpected payload')
            launched.push(rel)
            if (pass===2) {
                check(rel==='current.json' && pendingSeen && !has('pending.json'),'Fetch before healthy offline restore')
                reject({errMsg:'fixture offline'})
                return
            }
            if (!pass && launched.length===1) {
                check(rel==='current.json','Expected pointer first')
                success({statusCode:503})
                return
            }
            const response=await request('feed/'+rel)
            check(response.status===200,'Missing '+rel)
            const data=await response.arrayBuffer()
            if (!pass && rel.includes('/resources/')) {
                new Uint8Array(data)[0]^=1
                misses++
            }
            headers?.({header:{'Content-Length':String(data.byteLength)}})
            if (!aborted) success({statusCode:200,data})
        }).catch(fail)
        return {abort:()=>{aborted=true},onHeadersReceived:fn=>{headers=fn}}
    }
    return async ({report,messages,waitFor,flush}) => {
        const activated='LIN_UPDATE version='+feed.version+' '
        if (!pass) {
            await waitFor('LIN_UPDATE_REJECTED code=-8')
            check(misses===1 && launched.filter(f=>f==='current.json').length===2,'Retry/tamper not exercised')
            check(!has('current.json') && !pendingSeen && !messages.some(s=>s.startsWith(activated)),'Bad asset activated')
            check(!fs.names().some(s=>s.includes('/resources/')),'Tampered data cached')
            report('WX_TAMPER_REJECTED')
        } else {
            await waitFor(activated)
            await until(()=>pendingSeen && has('current.json') && !has('pending.json'),'confirmed release')
            check(!fs.names().some(s=>s.endsWith('.part')),'Temporary file left behind')
            if (pass===1) {
                check(launched.length===feed.assets+3 && fs.names().filter(s=>s.includes('/resources/')).length===feed.assets,
                    'Expected full asset set')
                report('WX_UPDATE_COMMITTED')
            } else {
                await until(()=>launched.length===3,'offline request and bounded retries')
                check(launched.every(s=>s==='current.json'),'Redownloaded asset while offline')
                check(messages.filter(s=>s.startsWith(activated)).length===1,'Extra activation')
                report('WX_UPDATE_OFFLINE')
                report('WX_UPDATES_DONE')
                return
            }
        }
        await flush()
        await fs.persist()
        sessionStorage.setItem('update-pass',String(pass+1))
        location.reload()
    }
}
