import assert from 'node:assert/strict'
import {exists,json,read,gameFolder} from '../../tools/shared/host.mjs'

export const id = process.argv[2] || json('bin/editor/debug.json').game
assert.match(id,/^[a-z][a-z0-9_]{0,47}$/)
export const base=gameFolder(id)
export const cfg=json(base+'/game.json')
const specFile=base+'/tests/editor.json'
export const recipe=exists(specFile)?json(specFile):{}
export const source=base+'/game/'+(recipe.source ?? 'bootstrap/main.lin')
assert.match(source.slice(base.length),/^\/game\/(?:bootstrap|features\/[a-z0-9_]+)\/[a-z0-9_]+\.lin$/)
export const file=read(source)
