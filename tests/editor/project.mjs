import assert from 'node:assert/strict'
import {exists,json,read} from '../../tools/shared/host.mjs'

export const id = process.argv[2] || json('bin/editor/debug.json').game
assert.match(id,/^[a-z][a-z0-9_]{0,47}$/)
const roots=['examples/'+id,'games/'+id].filter(p=>exists(p+'/game.json'))
assert.equal(roots.length,1,'Unknown or ambiguous project '+id)
export const base=roots[0]
export const cfg=json(base+'/game.json')
const specFile=base+'/tests/editor.json'
export const recipe=exists(specFile)?json(specFile):{}
export const source=base+'/fixed/game_bootstrap/'+(recipe.source ?? 'screen.lin')
assert.match(source.slice(base.length),/^\/fixed\/game_bootstrap\/[a-z0-9_]+\.lin$/)
export const file=read(source)
