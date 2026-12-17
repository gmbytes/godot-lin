// Build source or playable ZIPs from explicit roots only. Never archive keys or editor data.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {root, spec, inside, digest, exists, json, files, temporary, write} from '../shared/host.mjs'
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
    return /(^|\/)(?:\.lin|\.git|\.godot|\.vscode|\.idea)(\/|$)/.test(name) ||
        /^(?:(?:examples|games)\/[^/]+|framework\/templates\/starter)\/godot\/(?:framework|packages|addons\/godot_lin)(\/|$)/.test(name) ||
        /^plugins\/third-party\/.*\.(?:zip|7z|tar|gz|exe|msi|apk|log)$/i.test(name) ||
        /(^|\/)(?:\.env(?:\..*)?|export_credentials\.cfg|project\.private\.config\.json)$/.test(name)
}
export function* sources() {
    for (const name of ['.gitignore','.gitattributes','.gitmodules','LICENSE','README.md','justfile','godot_lin.code-workspace'])
        yield [name,name]
    for (const dir of ['docs','examples','games','framework','tools','tests','plugins/third-party']) {
        for (const [name,file] of files(dir,p=>ignored(dir+'/'+p))) yield [dir+'/'+name,file]
    }
    const plugin = 'plugins/godot-lin-for-mini-game'
    if (exists(plugin+'/lin.toml')) {
        for (const name of ['.gitignore','.gitattributes','LICENSE','README.md','justfile','lin.toml','main.lin','export_test.lin'])
            yield [plugin+'/'+name,plugin+'/'+name]
        for (const [name,file] of files(plugin+'/runtime')) yield [plugin+'/runtime/'+name,file]
    }
}
async function playable(id,folder) {
    const base = 'bin/games/'+id+'/'+folder
    const dest = base+'/packages/fixed'
    const identity = json(base+'/identity.json')
    assert(identity.game===id && identity.lin===spec.lin.version, 'Stale package '+base)
    const list = []
    if (folder==='wechat_wasm32') {
        const {verified} = await import('../exporters/wechat/preview.mjs')
        verified(id,base)
    }
    if (folder.endsWith('_x86_64')) {
        const win = folder==='windows_x86_64'
        for (const name of [id+(win?'.exe':'.x86_64'),id+'.pck',win?'game.dll':'libgame.so']) list.push([name,dest+'/'+name])
        assert.equal(digest(dest+'/'+(win?'game.dll':'libgame.so')),identity.build)
    } else {
        assert.equal(digest(dest+'/lin.wasm'),identity.build)
        list.push(...files(dest))
    }
    if (folder!=='wechat_wasm32') {
        list.push(['notices/lin.txt','bin/deps/toolchains/lin-'+spec.lin.version+'-windows-x86_64/LICENSE'])
        list.push(['notices/third_party.md','docs/third_party.md'])
        const font = (exists('examples/'+id)?'examples/':'games/')+id+'/godot/fonts/ofl.txt'
        if (exists(font)) list.push(['notices/ofl.txt',font])
        const notice = 'bin/deps/templates/compact_2d/godot_copyright.txt'
        if (exists(notice)) list.push(['notices/godot.txt',notice])
    }
    return list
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
