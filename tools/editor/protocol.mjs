// LSP and DAP frame lengths count UTF-8 bytes. Do not split packets at line endings.
import assert from 'node:assert/strict'

export function frame(message) {
    const body = Buffer.from(JSON.stringify(message))
    return Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'),body])
}
export function decode(receive) {
    let input = Buffer.alloc(0)
    return chunk => {
        input = Buffer.concat([input,chunk])
        while (true) {
            const header = input.indexOf('\r\n\r\n')
            if (header === -1) { assert(input.length < 8192,'Oversized protocol header'); return }
            const length = Number(/^Content-Length:\s*(\d+)\s*$/im.exec(input.toString('ascii',0,header))?.[1])
            assert(Number.isSafeInteger(length) && length > 0 && length <= 64*1024*1024,'Invalid packet length')
            const start = header + 4
            if (input.length < start + length) return
            const body = JSON.parse(input.toString('utf8',start,start + length))
            input = input.subarray(start + length)
            receive(body)
        }
    }
}
