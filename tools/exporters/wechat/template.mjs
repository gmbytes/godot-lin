// Godot remains an input to the build. Package a supplied 2D template or the
// verified official single-thread template, without compiling an engine locally.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {brotliCompressSync, brotliDecompressSync, constants} from 'node:zlib'
import {write, exists, inside, root, sha} from '../../shared/host.mjs'
import {readZip} from '../../shared/archive.mjs'

const [archive, output] = process.argv.slice(2)
inside(root+'/bin',output)
const zip = readZip(archive)
const js = zip.get('godot.js').read(), wasm = zip.get('godot.wasm').read()
assert(js.includes('GodotJSWrapper') && js.includes('copyToFS') && WebAssembly.validate(wasm), 'Missing bridge or WASM')
write(output+'/godot.js',js)
const cached = 'bin/cache/godot-'+sha(wasm)+'.wasm.br'
if (!exists(cached) || !brotliDecompressSync(fs.readFileSync(cached)).equals(wasm)) {
    const data = brotliCompressSync(wasm,{params:{[constants.BROTLI_PARAM_QUALITY]:11}})
    assert(brotliDecompressSync(data).equals(wasm))
    write(cached,data)
}
fs.copyFileSync(cached,output+'/godot.wasm.br')
console.log(archive,wasm.length,'WASM bytes,',fs.statSync(cached).size,'Brotli bytes')
