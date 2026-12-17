// Build a reusable SDK or an explicitly requested standalone game source ZIP.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {sources,ignored,safeBytes} from '../bundle/main.mjs'
import {paths} from '../editor/preview.mjs'
import {root,inside,files,read,temporary,write,digest} from '../shared/host.mjs'
import {writeZip} from '../shared/archive.mjs'
import {describe,checkVersion} from './bootstrap.mjs'

const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n')
const wrap=['lin','vscode','plugin','test-layout','build','run','dev','test','test-editor','bench-editor','native-debug','index','editor','debug','check',
    'generate','probe','migrate','export','preview','bundle','patch','paths','services','live','updates','unit','validate','replay',
    'list','device','test-device','wechat-targets','web-engine','binding','binding-nogc','binding-scenes','stage-update','bench','packages','web-sizes']

function wrapper(id) {
    const fixed=new Set(['lin','vscode','plugin','test-layout','check','unit','list','web-engine','binding','binding-nogc','binding-scenes','generate'])
    const recipes=wrap.map(task=>task+' *$SDK_ARGS:\n    node bootstrap/sdk/bootstrap.mjs exec '+task+(fixed.has(task)?'':' '+id)+'; exit $LASTEXITCODE')
    return 'set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]\nset quiet\n\n'+
        'default:\n    just --list\n\nsetup *$SDK_ARGS:\n    node bootstrap/sdk/bootstrap.mjs setup; exit $LASTEXITCODE\n\n'+
        'upgrade-framework *$SDK_ARGS:\n    node bootstrap/sdk/bootstrap.mjs upgrade; exit $LASTEXITCODE\n\n'+
        'rollback-framework *$SDK_ARGS:\n    node bootstrap/sdk/bootstrap.mjs rollback; exit $LASTEXITCODE\n\n'+recipes.join('\n\n')+'\n'
}

export function kit(dir,version,customize=()=>{}) {
    checkVersion(version)
    const contents=[['framework/license.txt',Buffer.from(read('LICENSE'))]]
    for(const [name,file] of sources()) {
        if (name.startsWith('examples/') || name.startsWith('games/') || ['README.md','.gitignore','LICENSE','.gitmodules','.gitattributes'].includes(name)) continue
        // A shared SDK must work even when the game has a different ID or
        // no example assets. Keep the authoring path as a reference, not a broken link.
        let data=safeBytes(name,file)
        if (/^(docs|tools)\/.*\.md$/.test(name)) {
            const text=data.toString('utf8').replace(/\[([^\]\n]+)\]\((?:\.\.\/)+(examples\/[^)\n]+)\)/g,
                (_,label,example)=>label+'（主仓路径 `'+example+'`）')
            data=Buffer.from(text)
        }
        contents.push([name==='justfile'?'sdk.just':name,data])
    }
    customize(contents)
    const archive=dir+'/framework-'+version+'.zip'
    const entries=writeZip(archive,contents)
    const lock=describe(version,archive,entries)
    write(archive.replace(/\.zip$/,'.json'),json(lock))
    return {lock,archive}
}

export function standalone(id,dir,lock,archive) {
    const game=paths(id)
    assert.equal(digest(archive),lock.sha256)
    const pkg='vendor/framework-'+lock.version
    const entries=[
        ['framework.lock.json',json(lock)],
        ['justfile',Buffer.from(wrapper(id))],
        ['bootstrap/sdk/bootstrap.mjs',Buffer.from(read('tools/sdk/bootstrap.mjs'))],
        ['bootstrap/shared/archive.mjs',Buffer.from(read('tools/shared/archive.mjs'))],
        [pkg+'.zip',fs.readFileSync(archive)],[pkg+'.json',json(lock)],
        ['LICENSE',Buffer.from(read('LICENSE'))],['.gitattributes',Buffer.from(read('.gitattributes'))],['.gitmodules',Buffer.alloc(0)],
        ['.gitignore',Buffer.from(read('.gitignore')+'\n# Standalone SDK restored by just setup\n/framework/\n/tools/\n/tests/\n/docs/\n/plugins/\n/sdk.just\n/godot_lin.code-workspace\n!/vendor/framework-*.zip\n')],
        ['README.md',Buffer.from('# '+id+'\n\n游戏目录为 games/'+id+'。使用 just setup 校验和恢复已锁定的框架，运行 just test 或 just run。\n\n'+
            '开发使用 just dev，检查代码与资源使用 just validate。框架使用手册见 [docs/framework.md](docs/framework.md)，独立工作区命令默认传入游戏名。\n\n'+
            '将可信版本的框架 ZIP 与 JSON 放进 vendor/，用 just upgrade-framework <版本> 比对差异。追加 --apply 可在隔离验证后切换。just rollback-framework --apply 恢复上一个版本。请保留旧版本归档。\n')]
    ]
    const prefix='games/'+id+'/'
    for (const [name,file] of files(game,n=>ignored(prefix+n)||/^(bin|keys|data)(\/|$)/.test(n))) {
        const leaf=prefix+name
        if (/\.(exe|dll|so|dylib|pdb|apk|lbc|linmeta|zip|wasm|log|tmp)$/i.test(name)) continue
        entries.push([leaf,safeBytes(leaf,file)])
    }
    assert(entries.some(([key])=>key===prefix+'game.json'))
    const dest=dir+'/'+id+'_source_'+lock.version+'.zip'
    writeZip(dest,entries)
    return dest
}

function publish(file) {
    const dest=inside(root+'/bin/dist','bin/dist/'+path.basename(file))
    if(fs.existsSync(dest)) assert.equal(digest(dest),digest(file),'Version exists with different content. Choose a new version.')
    else fs.renameSync(file,dest)
    console.log(dest,digest(dest))
}

if (import.meta.main) {
    const args=(process.env.LIN_ARGS||'').trim().split(/\s+/)
    const game=process.argv[2]==='standalone'
    assert.equal(args.length,game?2:1,'just sdk <version> | just standalone <game> <version>')
    const version=args.at(-1)
    const tmp=temporary('bin/dist')
    try {
        const {lock,archive}=kit(tmp.dir,version)
        if (game) publish(standalone(args[0],tmp.dir,lock,archive))
        else { publish(archive); publish(archive.replace(/\.zip$/,'.json')) }
    } finally { tmp.close() }
}
