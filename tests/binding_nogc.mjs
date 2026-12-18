// 子模块在 finally 中同步删除临时 DLL。Windows 扫描器可能短暂持有文件。
// 只把本次 linkcheck 目录的清理延迟到导入结束，不重跑或拦截编译和断言。
import fs from 'node:fs'
import {rm} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

const base=path.resolve('plugins/godot-lin-binding')
const bin=path.join(base,'bin')
const test=pathToFileURL(path.join(base,'tests','nogc.mjs'))
const previous=new Set(fs.existsSync(bin)?fs.readdirSync(bin):[])
const cleanup=new Set()
const original=fs.rmSync
try {
    if (process.platform==='win32') fs.rmSync=(file,options)=>{
        const dir=typeof file==='string'?path.basename(file):''
        if (options?.recursive && options.force && /^linkcheck_[0-9a-zA-Z]{6}$/.test(dir) &&
            !previous.has(dir) && path.dirname(file)===bin && !fs.lstatSync(file).isSymbolicLink()) {
            cleanup.add(file)
            return
        }
        return original(file,options)
    }
    await import(test.href)
} finally {
    fs.rmSync=original
    for(const dir of cleanup) await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200})
}
