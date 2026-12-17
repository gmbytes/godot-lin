// Repeat the same editor gesture after one warm-up. Keep raw wall times for cross-run comparisons.
import assert from 'node:assert/strict'
import {save} from '../shared/host.mjs'

export const samples=50
export async function measure(id,key,goalMs,action) {
    await action(0)
    const times=[]
    let failures=0
    try {
        for (let i=1;i<=samples;i++) {
            const start=performance.now()
            await action(i)
            times.push(Number((performance.now()-start).toFixed(2)))
            if (i%10===0) console.log(key,i+'/'+samples)
        }
    } catch(e) {
        // An unacknowledged activation may leave the app in an unknown state.
        // Do not mix samples taken after the failure into the same measurement.
        failures++
        throw e
    } finally {
        const sorted=times.toSorted((a,b)=>a-b)
        const quantile=p=>sorted[Math.ceil(p*times.length)-1]??null
        const p50=quantile(.50),p95=quantile(.95),p99=quantile(.99)
        const report={game:id,metric:key,unit:'ms',completed:times.length,failures,goalMs,p50,p95,p99,
            reached:!failures && times.length===samples && p95<=goalMs,times}
        save('bin/reports/'+id+'_'+key+'.json',report)
        console.log(key,'ms',JSON.stringify({...report,times:undefined}))
    }
    assert.equal(times.length,samples)
}
