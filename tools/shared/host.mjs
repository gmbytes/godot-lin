// Host utilities for archive tooling, network fixtures and optional platform SDKs.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

export const sdkRoot = path.resolve(import.meta.dirname, '../..')
export const sdkPrefix = path.basename(path.dirname(sdkRoot))==='thirdparty' && fs.existsSync(sdkRoot+'/framework.lock.json') ? 'thirdparty/godot-lin/' : ''
export const root = sdkPrefix ? path.resolve(sdkRoot,'../..') : sdkRoot
export const slash = p => p.replaceAll('\\', '/')
export const read = file => fs.readFileSync(file, 'utf8')
export const json = file => JSON.parse(read(file))
export const spec = json(sdkRoot + '/plugins/third-party/dependencies.json')
export const engine = root + '/bin/deps/godot/Godot_v' + spec.godot.version + '_win64_console.exe'
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const digest = file => sha(fs.readFileSync(file))
export const exists = fs.existsSync
export const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, data)
}
export const save = (file, data) => write(file, JSON.stringify(data, null, 2) + '\n')

export function gameFolder(id) {
    assert(/^[a-z][a-z0-9_]{0,47}$/.test(id) && !id.endsWith('_') && !id.includes('__'),'Invalid game ID')
    if (sdkPrefix) {
        assert.equal(json(inside(root,root+'/game.json')).product,id,'Unknown standalone game')
        return '.'
    }
    const candidates=['examples/'+id,'games/'+id].filter(dir=>exists(inside(root,root+'/'+dir+'/game.json')))
    assert.equal(candidates.length,1,'Expected a unique project for '+id)
    return candidates[0]
}

// A standalone game may be the root itself. Its inputs still have to be descendants.
export function gameDirectory(dir) {
    return sdkPrefix && path.resolve(dir)===root ? root : inside(root,dir)
}

export function gameOutput(id) {
    const channel=process.env.LIN_RELEASE_CHANNEL || 'local'
    for(const value of [id,channel]) assert(/^[a-z][a-z_0-9]{0,47}$/.test(value),'Invalid game ID or channel')
    return 'bin/games/'+id+(channel==='local'?'':'/channels/'+channel)
}

export function inside(base, file) {
    const target = path.resolve(file)
    const rel = path.relative(path.resolve(base), target)
    assert(rel && !path.isAbsolute(rel) && !rel.split(path.sep).includes('..'), 'Unsafe path ' + target)
    let p = target
    while (p !== path.dirname(p)) {
        assert(!fs.lstatSync(p, {throwIfNoEntry:false})?.isSymbolicLink(), 'Unexpected link ' + p)
        p = path.dirname(p)
    }
    return target
}

export function* files(dir, ignore = () => false, base = dir) {
    if (!exists(dir)) return
    for (const entry of fs.readdirSync(dir, {withFileTypes:true}).sort((a,b) => a.name.localeCompare(b.name))) {
        const file = path.join(dir, entry.name)
        const name = slash(path.relative(base, file))
        if (ignore(name)) continue
        assert(!entry.isSymbolicLink(), 'Unexpected link: ' + file)
        if (entry.isDirectory()) yield* files(file, ignore, base)
        else { assert(entry.isFile(), file); yield [name, file] }
    }
}

export function temporary(base, prefix = 'tmp_') {
    inside(root + '/bin', base)
    fs.mkdirSync(base,{recursive:true})
    const dir = fs.mkdtempSync(path.join(path.resolve(base),prefix))
    return {dir:slash(dir), close() {
        // Windows 扫描新生成的 EXE、DLL 时，部分 Node 版本不会对 rmSync 的 EPERM 重试。
        const delay=new Int32Array(new SharedArrayBuffer(4))
        for(let attempt=0;;attempt++) {
            const target=inside(base,dir)
            try { fs.rmSync(target,{recursive:true,force:true}); return }
            catch(error) {
                if(process.platform!=='win32' || attempt===10 || !['EPERM','EBUSY','ENOTEMPTY'].includes(error.code)) throw error
                Atomics.wait(delay,0,0,100*(attempt+1))
            }
        }
    }}
}

export function run(exe, args, options = {}) {
    const proc = spawnSync(exe, args, {encoding:'utf8', timeout:180000, windowsHide:true, maxBuffer:64*1024*1024, ...options})
    if (proc.error) throw proc.error
    const output = (proc.stdout || '') + (proc.stderr || '')
    if (options.log) write(options.log,output)
    assert.equal(proc.status,0,exe + ' failed\n' + output.slice(-2000))
    return output
}
