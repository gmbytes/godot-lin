// ZIP32 stored/deflated entries for release archives and APK inspection.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {crc32, inflateRawSync, deflateRawSync} from 'node:zlib'

export function readZip(file) {
    const buf = fs.readFileSync(file)
    const end = buf.lastIndexOf(Buffer.from('504b0506','hex'))
    assert(end >= 0 && end+22+buf.readUInt16LE(end+20) === buf.length, 'Invalid ZIP: ' + file)
    const entries = new Map()
    let at = buf.readUInt32LE(end+16)
    for (let i=0; i<buf.readUInt16LE(end+10); ++i) {
        assert.equal(buf.readUInt32LE(at),0x02014b50)
        const n = buf.readUInt16LE(at+28), method = buf.readUInt16LE(at+10)
        const name = buf.toString('utf8',at+46,at+46+n)
        const compressed = buf.readUInt32LE(at+20), bytes = buf.readUInt32LE(at+24)
        const offset = buf.readUInt32LE(at+42), crc = buf.readUInt32LE(at+16)
        assert(!entries.has(name) && (method === 0 || method === 8),name)
        assert.equal(buf.readUInt32LE(offset),0x04034b50)
        const start = offset + 30 + buf.readUInt16LE(offset+26) + buf.readUInt16LE(offset+28)
        entries.set(name,{bytes,compressed,read() {
            const chunk = buf.subarray(start,start+compressed)
            const data = method === 0 ? chunk : inflateRawSync(chunk,{maxOutputLength:Math.max(1,bytes)})
            assert.equal(data.length,bytes,name)
            assert.equal(crc32(data),crc,name)
            return data
        }})
        at += 46 + n + buf.readUInt16LE(at+30) + buf.readUInt16LE(at+32)
    }
    return entries
}

export function writeZip(file, entries) {
    const chunks = [], directory = [], names = new Set()
    let offset = 0
    for (const [name, data] of entries) {
        assert(!name.startsWith('/') && !/[\\:]/.test(name) && !name.split('/').includes('..') && !names.has(name.toLowerCase()), name)
        names.add(name.toLowerCase())
        const key = Buffer.from(name)
        const body = deflateRawSync(data,{level:6})
        const h = Buffer.alloc(30)
        h.writeUInt32LE(0x04034b50)
        h.writeUInt16LE(20,4)
        h.writeUInt16LE(0x800,6)
        h.writeUInt16LE(8,8)
        h.writeUInt16LE(33,12)
        h.writeUInt32LE(crc32(data),14)
        h.writeUInt32LE(body.length,18)
        h.writeUInt32LE(data.length,22)
        h.writeUInt16LE(key.length,26)
        const d = Buffer.alloc(46)
        d.writeUInt32LE(0x02014b50)
        d.writeUInt16LE(0x314,4)
        h.copy(d,6,4,30)
        d.writeUInt16LE(/\.(?:x86_64|sh)$/.test(name)?0o100755:0o100644,40)
        d.writeUInt32LE(offset,42)
        chunks.push(h,key,body)
        directory.push(d,key)
        offset += h.length + key.length + body.length
    }
    assert(names.size > 0)
    const index = Buffer.concat(directory)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(names.size,8)
    end.writeUInt16LE(names.size,10)
    end.writeUInt32LE(index.length,12)
    end.writeUInt32LE(offset,16)
    fs.writeFileSync(file, Buffer.concat([...chunks,index,end]))
    const zip = readZip(file)
    assert.equal(zip.size,names.size)
    for (const e of zip.values()) e.read()
    return zip
}
