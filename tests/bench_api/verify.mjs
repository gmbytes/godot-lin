// Only reads test output. The workspace Lin tool stages, builds, validates and writes all artifacts.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {analyze, geometric, quantile, verdict} from './stats.mjs'

const read = name => readFileSync(process.argv[2]+'/'+name,'utf8')
const data = JSON.parse(read('data.json'))
const csv = read('samples.csv').trim().split(/\r?\n/)
assert.equal(quantile([9,1,3,5]),4)
assert.equal(quantile([5,1,3]),3)
assert.ok(Math.abs(geometric([.5,2])-1)<1e-12)
assert.equal(verdict(Array(18).fill(1),Array(18).fill(2),6),-1)
assert.equal(verdict(Array(18).fill(2),Array(18).fill(1),6),1)
assert.equal(verdict(Array(18).fill(2),Array(18).fill(2),6),0)
assert.equal(verdict([...Array(12).fill(1),...Array(6).fill(3)],Array(18).fill(2),6),0)
assert.equal(verdict([1],[2],1),0)
assert.equal(csv.length,1+data.runs.reduce((sum,r) => sum+r.checks,0))
const html = read('report.html')
assert.ok(!html.includes('BENCH_DATA') && !html.includes('/*BENCH_STATS*/'))
assert.deepEqual(JSON.parse(html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1]),data)
const quick = data.runs[0].mode==='quick'
assert.equal(data.cases.length,46)
for (const [i,item] of data.cases.entries()) assert.equal(item.id,i)
const hosts = [...new Set(data.runs.map(r=>r.flavor))]
assert.ok(hosts.includes('standard'))
assert.equal(hosts.includes('managed'),Object.hasOwn(data.sha256,'ApiBench.dll'))
for (const host of hosts) {
    const {runs,languages,totals,groups,metrics,all,rounds} = analyze(data,host)
    assert.equal(rounds,quick ? 1 : 18)
    assert.deepEqual(groups.map(g=>[g.id,g.items.length]),[['A1',13],['A2',4],['A3',9],['A4',14],['D1',2],['D2',4]])
    for (const [index,run] of runs.entries()) {
        assert.deepEqual(run,JSON.parse(read(host+'_'+index+'.json')))
        assert.equal(run.mode,data.runs[0].mode)
        for (const k of ['cpu','arch','os','commit','debug']) assert.equal(run[k],data.runs[0][k])
        assert.equal(run.runtime,host==='managed' ? '.NET 10.0.5 / CoreCLR JIT' : '')
        assert.equal(run.warmups,quick ? 1 : 3)
        assert.equal(run.rounds,quick ? 1 : 6)
        for (const item of metrics) {
            const samples = run.rows.filter(r=>r.id===item.id)
            assert.deepEqual(samples.map(s=>s.round),quick ? [-1,0] : [-3,-2,-1,0,1,2,3,4,5])
            for (const s of samples) {
                assert.deepEqual([...s.order].sort(),[...languages].sort())
                assert.deepEqual(Object.keys(s.samples).sort(),[...languages].sort())
                assert.equal(s.n,item.count)
                for (const k of languages) {
                    assert.ok(Number.isInteger(s.samples[k].us) && s.samples[k].us>0)
                    assert.equal(s.samples[k].score,s.samples.gd.score)
                }
            }
            if (!quick) {
                const orders = samples.filter(s=>s.round>=0).map(s=>s.order.join(','))
                assert.equal(new Set(orders).size,host==='managed' ? 6 : 2)
                for (const k of languages) for (let j=0;j<languages.length;j++)
                    assert.equal(orders.filter(o=>o.split(',')[j]===k).length,6/languages.length)
            }
        }
    }
    for (const lang of languages) {
        const times = runs.flatMap(r => Array.from({length:r.rounds},(_,t) =>
            r.rows.reduce((v,s) => s.round===t ? v+s.samples[lang].us : v,0))).sort((a,b)=>a-b)
        const middle = quick ? times[0] : (times[8]+times[9])/2
        assert.ok(Math.abs(middle/1e6-totals[lang].median)<1e-9)
        assert.ok(all.geo[lang]>0 && Number.isFinite(all.geo[lang]))
    }
    console.log(host,rounds+' rounds',languages.map(k=>k+'='+totals[k].median.toFixed(4)+'s').join(' '))
    if (!quick) for (const g of groups)
        console.log(g.id,languages.filter(k=>k!=='lin').map(k=>'lin/'+k+'='+g.geo[k].toFixed(3)+'x ('+g.counts[k].join('/')+')').join('  '))
}
console.log('PASS 46 cases, paired checksums, order balance, warm-up exclusion, aggregate medians and embedded report')
