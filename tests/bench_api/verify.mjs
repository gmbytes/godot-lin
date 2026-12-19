// Only reads test output. The workspace Lin tool stages, builds, validates and writes all artifacts.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {analyze, geometric, quantile, verdict} from './stats.mjs'

const root = process.argv[2]
const latest = process.argv[3] === '--latest'
const page = readFileSync(root+(latest ? '/index.html' : '/report.html'),'utf8')
const payload = page.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)
assert.ok(payload,'Missing 46-case report. Run just bench-api --dotnet first.')
const embedded = JSON.parse(payload[1])
assert.match(embedded.id,/^\d+$/)
const directory = latest ? root+'/object_glue/'+embedded.id : root
const read = name => readFileSync(directory+'/'+name,'utf8')
const data = JSON.parse(read('data.json'))
const csv = read('samples.csv').trim().split(/\r?\n/)
const spec = JSON.parse(readFileSync('plugins/third-party/dependencies.json','utf8'))
assert.ok(['quick','full'].includes(data.runs[0].mode))
const quick = data.runs[0].mode==='quick'
const hosts = [...new Set(data.runs.map(r=>r.flavor))]
assert.deepEqual(hosts.toSorted(),Object.hasOwn(data.sha256,'ApiBench.dll') ? ['managed','standard'] : ['standard'])
assert.equal(data.lin,spec.lin.version)
assert.deepEqual(data.cases,JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8')))
assert.equal(directory.split('/').at(-1),data.id)
assert.deepEqual(embedded,data)
if (latest) {
    assert.equal(data.runs[0].mode,'full')
    assert.equal(page,read('report.html'),'The latest report differs from its archive')
}
assert.equal(quantile([9,1,3,5]),4)
assert.equal(quantile([5,1,3]),3)
assert.ok(Math.abs(geometric([.5,2])-1)<1e-12)
assert.equal(verdict(Array(18).fill(1),Array(18).fill(2),6),-1)
assert.equal(verdict(Array(18).fill(2),Array(18).fill(1),6),1)
assert.equal(verdict(Array(18).fill(2),Array(18).fill(2),6),0)
assert.equal(verdict([...Array(12).fill(1),...Array(6).fill(3)],Array(18).fill(2),6),0)
assert.equal(verdict([1],[2],1),0)
assert.equal(csv.length,1+data.runs.reduce((sum,r) => sum+r.checks,0))
assert.ok(!page.includes('BENCH_DATA') && !page.includes('/*BENCH_STATS*/'))
assert.ok(page.includes(readFileSync(new URL('./stats.mjs',import.meta.url),'utf8')),'Report statistics differ from the verifier')
// CSV must preserve actual execution order, including warm-ups and every language.
assert.equal(csv[0],'host,process,round,phase,group,id,case,position,language,iterations,elapsed_us,checksum')
let cursor = 1
for (const run of data.runs) {
    assert.equal(run.commit,spec.godot.commit)
    assert.ok(Number.isInteger(run.process) && run.process>=0 && run.process<(quick ? 1 : 3))
    const log = read(run.flavor+'_'+run.process+'.log')
    assert.deepEqual(log.split(/\r?\n/).filter(s=>s.startsWith('BENCH_OK ')).map(s=>s.trim()),
        [`BENCH_OK ${run.checks} ${run.runtime}`.trim()])
    assert.doesNotMatch(log,/ERROR:|WARNING:/)
    for (const row of run.rows) {
        const item = data.cases[row.id]
        for (const [position,lang] of row.order.entries()) {
            const sample = row.samples[lang]
            const expected = [run.flavor,run.process,row.round,row.round<0?'warmup':'sample',item.group,
                row.id,JSON.stringify(item.name),position+1,lang,row.n,sample.us,sample.score]
            assert.equal(csv[cursor++],expected.join(','))
        }
    }
}
assert.equal(cursor,csv.length)
assert.equal(data.cases.length,46)
for (const [i,item] of data.cases.entries()) assert.equal(item.id,i)
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' vs '+b)
for (const host of hosts) {
    const {runs,languages,totals,groups,metrics,all,rounds} = analyze(data,host)
    assert.equal(runs.length,quick ? 1 : 3)
    assert.equal(rounds,quick ? 1 : 18)
    assert.deepEqual(groups.map(g=>[g.id,g.items.length]),[['A1',13],['A2',4],['A3',9],['A4',14],['D1',2],['D2',4]])
    for (const [index,run] of runs.entries()) {
        assert.equal(run.process,index)
        assert.deepEqual(run,JSON.parse(read(host+'_'+index+'.json')))
        assert.equal(run.mode,data.runs[0].mode)
        for (const k of ['cpu','arch','os','commit','debug']) assert.equal(run[k],data.runs[0][k])
        assert.equal(run.runtime,host==='managed' ? '.NET 10.0.5 / CoreCLR JIT' : '')
        assert.equal(run.warmups,quick ? 1 : 3)
        assert.equal(run.rounds,quick ? 1 : 6)
        assert.equal(run.rows.length,metrics.length*(run.warmups+run.rounds))
        assert.equal(run.checks,run.rows.length*languages.length)
        for (const item of metrics) {
            assert.equal(item.count,quick ? (item.id===45 ? 16 : 4096) : data.cases[item.id].count)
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
    // Recompute each median from engine batches, independently of the page's quantile helper.
    for (const item of metrics) {
        for (const lang of languages) {
            const samples = runs.flatMap(r=>r.rows.filter(s=>s.id===item.id && s.round>=0)
                .map(s=>s.samples[lang].us/s.n))
            assert.deepEqual(item.times[lang].values,samples)
            const sorted = samples.toSorted((a,b)=>a-b)
            const median = (sorted[(rounds-1)>>1]+sorted[rounds>>1])/2
            close(item.times[lang].median,median)
            close(item.ratio[lang],item.times.lin.median/median)
        }
    }
    for (const lang of languages) {
        for (const group of groups) {
            const product = group.items.reduce((p,item)=>p*item.ratio[lang],1)
            close(group.geo[lang],product**(1/group.items.length))
        }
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
console.log('PASS '+data.id+' / 46 cases / '+(cursor-1)+' batches / checksums, order, medians, ratios, HTML, JSON, CSV')
