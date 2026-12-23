// Workspace commands live in the debugger VSIX. The SDK still owns the language server.
const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')

function sdkPrefix(root) {
    return fs.existsSync(path.join(root,'thirdparty/godot-lin/framework.lock.json')) ? 'thirdparty/godot-lin/' : ''
}

function projects(root) {
    const ids=new Map()
    if (sdkPrefix(root)) {
        const file=path.join(root,'game.json')
        const id=JSON.parse(fs.readFileSync(file,'utf8')).product
        if (!/^[a-z][a-z0-9_]{0,47}$/.test(id)) throw Error('Invalid game.json product')
        ids.set(id,file)
        return ids
    }
    for (const parent of ['examples','games']) {
        const folder=path.join(root,parent)
        if (!fs.existsSync(folder)) continue
        for(const entry of fs.readdirSync(folder,{withFileTypes:true})) {
            if (!entry.isDirectory() || !/^[a-z][a-z0-9_]{0,47}$/.test(entry.name)) continue
            const file=path.join(folder,entry.name,'game.json')
            if (!fs.existsSync(file)) continue
            if (ids.has(entry.name)) throw Error('Duplicate project '+entry.name)
            ids.set(entry.name,file)
        }
    }
    return ids
}
function owner(root,file) {
    if (!file) return
    const parts=path.relative(root,file).split(path.sep)
    if (sdkPrefix(root) && !['..','thirdparty'].includes(parts[0])) return projects(root).keys().next().value
    if (['examples','games'].includes(parts[0]) && parts.length>=3) return parts[1]
}
function activate(context) {
    const vscode=require('vscode')
    const {window,workspace,commands,RelativePattern}=vscode
    const folder=workspace.workspaceFolders?.find(f=>f.uri.scheme==='file' && fs.existsSync(path.join(f.uri.fsPath,sdkPrefix(f.uri.fsPath),'tools/workspace/src/editor.lin')))
    if (!folder || !workspace.isTrusted) return
    const root=folder.uri.fsPath
    const log=window.createOutputChannel('Godot + Lin')
    const use = x=>context.subscriptions.push(x)
    use(log)
    function remember(game,version=0) {
        const file=path.join(root,'bin/editor/selection.json')
        fs.mkdirSync(path.dirname(file),{recursive:true})
        const tmp=file+'.'+process.pid
        fs.writeFileSync(tmp,JSON.stringify({game,version}))
        fs.renameSync(tmp,file)
    }
    async function pick(manual) {
        const ids=projects(root)
        if (!ids.size) { await window.showInformationMessage('请先用 just new 创建项目'); return }
        const candidate=owner(root,window.activeTextEditor?.document.uri.fsPath)
        if (!manual && ids.has(candidate)) return candidate
        const id=await window.showQuickPick([...ids.keys()].sort(),{title:'Godot + Lin · 选择游戏'})
        if (!id) return
        if (manual) {
            const versions=JSON.parse(fs.readFileSync(ids.get(id),'utf8')).profiles
            const selected=await window.showQuickPick(versions.map(v=>({label:'v'+v.version,description:v.data,version:v.version})),{title:'共享文件和规则跳转使用的版本'})
            if (!selected) return
            remember(id,selected.version)
        } else remember(id)
        return id
    }
    use(commands.registerCommand('godot-lin.pickGame',()=>pick(false)))
    use(commands.registerCommand('godot-lin.selectContext',()=>pick(true)))
    let timer,active=false,disposed=false
    const pending=new Set()
    async function refresh() {
        if (active || disposed || !pending.size) return
        active=true
        const id=pending.values().next().value
        pending.delete(id)
        try {
            if (!projects(root).has(id)) return
            await new Promise((resolve,reject)=>{
                const child=spawn('just',['index',id],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']})
                for(const stream of [child.stdout,child.stderr]) stream.on('data',v=>log.append(v.toString()))
                child.on('error',reject)
                child.on('exit',code=>code===0?resolve():reject(Error('索引更新失败，项目 '+id)))
            })
        } catch(e) { log.appendLine(e.message);log.show(true) }
        finally { active=false; if(pending.size) void refresh() }
    }
    function changed(uri) {
        const id=owner(root,uri.fsPath)
        if (id) pending.add(id)
        else for(const name of projects(root).keys()) pending.add(name)
        clearTimeout(timer)
        timer=setTimeout(refresh,360)
    }
    use({dispose(){disposed=true;clearTimeout(timer)}})
    // The exporter rewrites generated Lin files only when the reader changes.
    // Data-only exports must not invalidate the language server's source tree.
    const sdk=sdkPrefix(root)
    const base=sdk ? '' : '{games,examples}/*/'
    const tables=base+'bin/config/src/*.lin'
    const runtime=sdk+'framework/{bindings,game,host}/**/*.lin'
    // A saved callback or page policy can change the generated API without a rename.
    const views=base+'game/features/*/{ui_*,controller}.lin'
    for (const pattern of [base+'{game,hot}/**/*.lin',base+'tests/host/*.lin',tables,base+'game.json',views,base+'godot/**/*.tscn',runtime,sdk+'framework/features.json']) {
        const namesOnly=pattern.endsWith('.lin') && pattern!==tables && pattern!==views
        const watcher=workspace.createFileSystemWatcher(new RelativePattern(folder,pattern),false,namesOnly,false)
        use(watcher)
        use(watcher.onDidCreate(changed))
        use(watcher.onDidDelete(changed))
        if(!namesOnly) use(watcher.onDidChange(changed))
    }
}
module.exports={activate,owner,projects,sdkPrefix}
