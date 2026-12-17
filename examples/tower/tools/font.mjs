// Rebuild only when the UI character set changes. The game ships with a subset.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {spec,run,read,write,files,exists,digest,temporary,inside} from '../../../tools/shared/host.mjs'
const font = 'examples/tower/godot/fonts/meadow.ttf'
const source = 'bin/deps/downloads/noto.ttf'
const names = {1:'Meadow',2:'Semibold',3:'Meadow Semibold',4:'Meadow Semibold',6:'Meadow-Semibold',16:'Meadow',17:'Semibold'}

// Re-encode the family and style names, keeping copyright, attribution and license records.
function rename(data) {
    assert.equal(data.readUInt16BE(0),0,'Expected format 0 name table')
    const count = data.readUInt16BE(2), start = data.readUInt16BE(4)
    const records = Buffer.from(data.subarray(0,start))
    const strings = []
    let offset = 0
    for (let i=0;i<count;i++) {
        const p = 6+12*i, platform = data.readUInt16BE(p)
        const id = data.readUInt16BE(p+6), from = start+data.readUInt16BE(p+10)
        let body = data.subarray(from,from+data.readUInt16BE(p+8))
        if (names[id]) body = platform===1?Buffer.from(names[id]):Buffer.from(names[id],'utf16le').swap16()
        records.writeUInt16BE(body.length,p+8)
        records.writeUInt16BE(offset,p+10)
        strings.push(body)
        offset+=body.length
    }
    return Buffer.concat([records,...strings])
}
function sum(data) {
    let n = 0
    for (let p=0;p<data.length;p+=4) n=(n+data.readUInt32BE(p))>>>0
    return n
}
export function meadow(data) {
    assert.equal(data.readUInt32BE(0),0x10000)
    const count = data.readUInt16BE(4)
    let pos = 12+16*count, head
    const header = Buffer.from(data.subarray(0,pos))
    const chunks = [header]
    for (let i=0;i<count;i++) {
        const p = 12+16*i, tag = data.toString('ascii',p,p+4)
        const from = data.readUInt32BE(p+8), length = data.readUInt32BE(p+12)
        assert(from+length<=data.length && tag!=='fvar','Expected static font')
        let body = Buffer.from(data.subarray(from,from+length))
        if (tag==='name') body=rename(body)
        if (tag==='head') {
            head=pos
            body.writeUInt32BE(0,8)
            body.copy(body,28,20,28) // Use the source creation date instead of the local build time.
        }
        const padded = Buffer.concat([body,Buffer.alloc((-body.length)&3)])
        header.writeUInt32BE(sum(padded),p+4)
        header.writeUInt32BE(pos,p+8)
        header.writeUInt32BE(body.length,p+12)
        chunks.push(padded)
        pos+=padded.length
    }
    const output = Buffer.concat(chunks)
    assert(head && output.includes(Buffer.from('Meadow','utf16le').swap16()))
    output.writeUInt32BE((0xb1b0afba-sum(output))>>>0,head+8)
    assert.equal(sum(output),0xb1b0afba)
    return output
}

// Keep QA labels and help dialogs in the same font as the battle UI.
export function towerText() {
    let text = '−×＋。！？【】「」·，…　'
    for (let i=32;i<127;i++) text+=String.fromCharCode(i)
    for (const dir of ['fixed','hot']) {
        for (const [name,file] of files('examples/tower/'+dir,p=>p.split('/').includes('.lin'))) {
            if (!name.endsWith('.lin')) continue
            for (const match of read(file).matchAll(/"((?:[^"\\\n]|\\.)*)"/gu)) text+=match[1]
        }
    }
    for (const [name,file] of files('examples/tower/resources/localization')) {
        if (name.endsWith('.json')) text += Object.values(JSON.parse(read(file))).join('')
    }
    return [...new Set(text)].sort().join('')
}

function subset(dir) {
    const hb = process.env.LIN_GAME_HB_SUBSET || 'hb-subset'
    const args = [source,'--text-file='+dir+'/text.txt']
    try {
        run(hb,[...args,'--variations=wght=650','--output-file='+dir+'/subset.ttf'])
    } catch (err) {
        if (err.code!=='ENOENT' || process.env.LIN_GAME_HB_SUBSET) throw err
        // FontTools is also available natively in Windows environments without hb-subset.
        run('fonttools',['subset',...args,'--no-recalc-timestamp','--output-file='+dir+'/variable.ttf'])
        run('fonttools',['varLib.instancer',dir+'/variable.ttf','wght=650','-o',dir+'/subset.ttf'])
    }
}

if (import.meta.main) {
    const tmp = temporary('bin/cache')
    try {
        const info = spec.noto_sans_sc
        inside('bin/deps',source)
        if (!exists(source)) {
            const file = tmp.dir+'/noto.ttf'
            run('curl.exe',['-fsSL','--retry','2',info.url,'-o',file])
            assert.equal(digest(file),info.sha256)
            fs.mkdirSync('bin/deps/downloads',{recursive:true})
            fs.renameSync(file,source)
        }
        assert.equal(digest(source),info.sha256)
        write(tmp.dir+'/text.txt',towerText())
        subset(tmp.dir)
        write(tmp.dir+'/meadow.ttf',meadow(fs.readFileSync(tmp.dir+'/subset.ttf')))
        fs.renameSync(tmp.dir+'/meadow.ttf',inside('examples/tower/godot/fonts',font))
        console.log(font,fs.statSync(font).size,'bytes')
    } finally {tmp.close()}
}
