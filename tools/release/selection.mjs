// Wire format shared by signing, packaging and the CDN verification command.
// The runtime independently reconstructs this canonical string in Lin.
import assert from 'node:assert/strict'
import {createHash,verify} from 'node:crypto'

function integer(n,min,max,label) {
    assert(Number.isSafeInteger(n) && n>=min && n<=max,'Invalid '+label)
    return n
}
export function statement(identity,p) {
    assert.equal(p.schema,2)
    for (const value of [identity.build,p.release]) assert(typeof value==='string' && /^[0-9a-f]{64}$/.test(value))
    for (const value of [identity.channel,p.cohort]) assert(typeof value==='string' && /^[a-z][a-z_0-9]{0,47}$/.test(value))
    integer(p.version,0,2147483647,'version')
    integer(p.issued,1,Number.MAX_SAFE_INTEGER,'issue time')
    integer(p.expires,p.issued+1,p.issued+2592000000,'expiry')
    integer(p.rollout,0,10000,'rollout in basis points')
    integer(p.min_api,1,65535,'minimum runtime API')
    return ['lin-update-v2',identity.build,identity.channel,p.release,p.version,p.issued,p.expires,p.rollout,p.cohort,p.min_api].join('|')
}
export function selection(identity,manifest,version,previous,sign,env=process.env) {
    const issued = Math.max(Date.now(),previous+1,Number(env.LIN_RELEASE_ISSUED_MS||0))
    const seconds = integer(Number(env.LIN_RELEASE_TTL||604800),1,2592000,'TTL in seconds')
    const release = createHash('sha256').update(manifest).digest('hex')
    const p = {schema:2, release, version, issued, expires:issued+seconds*1000,
        rollout:Number(env.LIN_RELEASE_ROLLOUT||10000), cohort:env.LIN_RELEASE_COHORT||'default', min_api:2}
    const signature = sign(Buffer.from(statement(identity,p))).toString('base64')
    return {...p,signature}
}
export function verifySelection(identity,p,pem) {
    const keys=['schema','version','release','issued','expires','cohort','rollout','min_api','signature']
    if (!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).length!==keys.length ||
        !keys.every(key=>Object.hasOwn(p,key)) || typeof p.signature!=='string') return false
    const signature=Buffer.from(p.signature,'base64')
    return signature.length===256 && signature.toString('base64')===p.signature &&
        verify('sha256',Buffer.from(statement(identity,p)),pem,signature)
}
