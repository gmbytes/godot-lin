// Build source or playable ZIPs from explicit roots only. Never archive keys or editor data.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {root, spec, gameOutput, inside, digest, exists, json, files, temporary, write} from '../shared/host.mjs'
import {writeZip} from '../shared/archive.mjs'

export const platforms = {windows:'windows_x86_64',linux:'linux_x86_64',web:'web_wasm32','web-2d':'web_2d_wasm32',wechat:'wechat_wasm32'}
export const forbidden = /(?:\.(?:pem|pfx|p12|key|keystore|jks|env|linmeta|idsig)|(?:^|\/)(?:export_credentials\.cfg|project\.private\.config\.json))$/i
export function safeBytes(name,file) {
    inside(root,file)
    const source = path.relative(root,file).replaceAll('\\','/')
    assert(!/^(keys|bin)\//i.test(name) && !/^keys\//i.test(source), 'Unexpected private path: '+name)
    assert(!forbidden.test(name) || (name==='project.private.config.json' && file.includes('wechat_wasm32') && fs.readFileSync(file,'utf8').trim()==='{}'), name)
    const data = fs.readFileSync(file)
    const key = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\r\n]+[a-zA-Z0-9+/=\s]{48,}-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/
    assert(!key.test(data.toString('latin1')), 'Private key in '+name)
    return data
}
export function ignored(name) {
    const patch = /^framework\/platforms\/(?:native|apple)\/lin_(\d+_\d+_\d+)_(?:elf|apple)\.patch$/.exec(name)
    if (patch) return patch[1]!==spec.lin.version.replaceAll('.','_')
    return /\.(?:gd|gdc|gde)(?:\.uid)?$/i.test(name) || /(^|\/)(?:\.lin|\.git|\.godot|\.vscode|\.idea)(\/|$)/.test(name) ||
        /^(?:(?:examples|games)\/[^/]+|framework\/templates\/starter)\/godot\/(?:framework|packages|addons\/godot_lin)(\/|$)/.test(name) ||
        /^plugins\/third-party\/.*\.(?:zip|7z|tar|gz|exe|msi|apk|log)$/i.test(name) ||
        /(^|\/)(?:\.env(?:\..*)?|export_credentials\.cfg|project\.private\.config\.json)$/.test(name)
}
export function* sources() {
    for (const name of ['.gitignore','.gitattributes','.gitmodules','LICENSE','README.md','justfile','godot_lin.code-workspace'])
        yield [name,name]
    // Public sources are an allowlist. Local games may be excluded only in .git/info/exclude.
    for (const dir of ['docs','examples','framework','tools','tests','plugins/third-party']) {
        if (dir==='examples' && !exists(dir)) continue
        for (const [name,file] of files(dir,p=>ignored(dir+'/'+p))) yield [dir+'/'+name,file]
    }
    // 源码 ZIP 没有主仓库的 Git 元数据，必须自带固定版本的绑定。
    const binding = 'plugins/godot-lin-binding'
    for (const name of ['.gitignore','.gitattributes','LICENSE','README.md','justfile','lin.toml'])
        yield [binding+'/'+name,binding+'/'+name]
    for (const folder of ['src','web','tools/bindgen','tests']) {
        const dir = binding+'/'+folder
        for (const [name,file] of files(dir,ignored)) {
            if (folder==='tests' && /^project\/(main\.tscn|project\.godot|probe\.gdextension)$/.test(name)) continue
            if ((folder === 'src' && name === 'schema.json') || /\.(?:lin|toml|mjs|js|gdextension|godot|tscn|tres)$/.test(name)) yield [dir+'/'+name,file]
        }
    }
    const plugin = 'plugins/godot-lin-for-mini-game'
    if (exists(plugin+'/lin.toml')) {
        for (const name of ['.gitignore','.gitattributes','LICENSE','README.md','justfile','lin.toml','main.lin','export_test.lin'])
            yield [plugin+'/'+name,plugin+'/'+name]
        for (const [name,file] of files(plugin+'/runtime')) yield [plugin+'/runtime/'+name,file]
    }
}
async function playable(id,folder) {
    const base = gameOutput(id)+'/'+folder
    const identity = json(base+'/identity.json')
    assert(identity.game===id && identity.lin===spec.lin.version, 'Stale package '+base)
    // 微信导入目录允许本机 AppID 和个人设置，归档只能读取干净的固定包。
    const wechat = folder==='wechat_wasm32'
    const dest = wechat?base+'/packages/fixed':'bin/dist/'+id+'_'+folder
    if (wechat) {
        const {verified} = await import('../exporters/wechat/preview.mjs')
        verified(id,base)
    }
    const binary = folder==='windows_x86_64'?'game.dll':folder==='linux_x86_64'?'libgame.so':'lin.wasm'
    assert.equal(digest(dest+'/'+binary),identity.build)
    return files(dest)
}
if (import.meta.main) {
    const [id,platform] = process.argv.slice(2)
    const folder = platforms[platform] || platform
    assert(Object.values(platforms).includes(folder),folder)
    const entries = id? await playable(id,folder):sources()
    const name = (id?id+'_'+folder:'lin_game_'+spec.lin.version.replaceAll('.','_'))+'.zip'
    const dest = 'bin/dist/'+name
    const tmp = temporary('bin/dist')
    try {
        const zip = writeZip(tmp.dir+'/'+name,Array.from(entries,([key,file])=>[key,safeBytes(key,file)]))
        fs.renameSync(tmp.dir+'/'+name,inside(root+'/bin/dist',dest))
        write(dest+'.sha256',digest(dest)+'  '+path.basename(dest)+'\n')
        console.log(dest, zip.size,'files',fs.statSync(dest).size,'bytes')
    } finally { tmp.close() }
}
