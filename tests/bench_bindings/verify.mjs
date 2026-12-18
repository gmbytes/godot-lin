// Read-only integration check. Recompute all figures directly from the Godot trace.
import assert from 'node:assert/strict'
import {json,read,spec} from '../../tools/shared/host.mjs'

const root = 'bin/reports/perf/bindings'
const data = json(root+'/results.json')
assert.match(data.run,/^run_\d+$/)
const archive = root+'/'+data.run
for (const file of ['index.html','results.json','samples.csv']) {
    assert.equal(read(root+'/'+file),read(archive+'/'+file),file+' must belong to the same run')
}
const {repeat, warmups, measurements} = data
const log = read(archive+'/engine.log')
const page = read(archive+'/index.html')
const csv = read(archive+'/samples.csv').trim().split(/\r?\n/).slice(1)
const cases = json('tests/bench_bindings/cases.json')
const languages = ['Lin','GDScript','C#']
assert.equal(measurements.length,40)
assert.equal(cases.length,40)
assert.equal(warmups,2)
assert.ok(repeat>=1 && repeat<=11)
assert.equal(data.lin,spec.lin.version)
assert.equal(data.engine_commit,spec.godot.commit)
assert.equal(data.dotnet,'.NET '+spec.benchmark_dotnet.runtime+' X64')
assert.equal(data.checks,126*(warmups+repeat))
assert.ok(log.includes('BENCH_RESULT PASS checks='+data.checks+' failures=0 code=false'))
assert.doesNotMatch(log,/ERROR:|WARNING:|CHECK_FAILED/)
assert.doesNotMatch(page,/@[A-Z]+@|NaN|Infinity|<script\b/)
assert.equal(page.match(/<section id=/g).length,4)

const close = (a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<=eps+1e-10,a+' vs '+b)
const raw = cases.map(()=>languages.map(()=>[]))
const rounds = log.split(/\r?\n/).filter(s=>s.startsWith('BENCH_ROUND '))
assert.equal(rounds.length,warmups+repeat)
let cursor=0
for(const [i,line] of rounds.entries()){
    const [,round,values]=line.split(' ')
    assert.equal(Number(round),i)
    const batch=values.split(';')
    assert.equal(batch.length,120)
    assert.equal(new Set(batch.map(s=>s.split(',').slice(0,2).join(','))).size,120)
    for(const [j,entry] of batch.entries()){
        const [row,lang,n,us]=entry.split(',').map(Number)
        const [,group,operation,,count]=cases[row-1]
        assert.equal(n,count)
        assert.ok(us>0)
        raw[row-1][lang].push(us)
        const sample=csv[cursor++].split(',')
        assert.deepEqual(sample.slice(0,9),[i<warmups?'warmup':'sample',i<warmups?i+1:i+1-warmups,
            j+1,row,group,JSON.stringify(operation),languages[lang],n,us].map(String))
        close(Number(sample[9]),us/n)
    }
}
assert.equal(cursor,csv.length)

const htmlRows=[...page.matchAll(/<tr><th scope="row"[^>]*>(.*?)<\/th>(.*?)<\/tr>/g)]
assert.equal(htmlRows.length,cases.length)
const scores = new Map()
for(const [i,item] of measurements.entries()){
    const [op,group,operation,key,n]=cases[i]
    assert.deepEqual([item.row,item.op,item.group,item.operation,item.key,item.iterations],[i+1,op,group,operation,key,n])
    assert.equal(htmlRows[i][1],operation+(group==='A4'?' SN':''))
    const medians=languages.map((language,index)=>{
        const {warmup_us,batch_us,median_us_per_op,min_us_per_op,max_us_per_op}=item[language]
        assert.deepEqual(warmup_us,raw[i][index].slice(0,warmups))
        assert.deepEqual(batch_us,raw[i][index].slice(warmups))
        const sorted=batch_us.toSorted((a,b)=>a-b)
        const median=(sorted[(repeat-1)>>1]+sorted[repeat>>1])/(2*n)
        close(median_us_per_op,median)
        close(min_us_per_op,sorted[0]/n)
        close(max_us_per_op,sorted.at(-1)/n)
        return median
    })
    const cells=[...htmlRows[i][2].matchAll(/<td[^>]*>([^<]*)/g)].map(m=>m[1])
    assert.equal(cells.length,6)
    for(let j=0;j<3;j++) close(Number(cells[j]),medians[j],0.00005)
    const best=Math.min(...medians)
    assert.equal(cells[5],medians.filter(x=>x===best).length>1?'并列':languages[medians.indexOf(best)])
    if(!scores.has(group)) scores.set(group,[[],[]])
    for(let j=1;j<3;j++){
        const ratio=medians[0]/medians[j]
        close(Number(cells[j+2].replace('×','')),ratio,0.005)
        scores.get(group)[j-1].push(ratio)
    }
}
for(const [group,lists] of scores){
    const section=page.split('<section id="'+group+'">')[1].split('</section>')[0]
    const summary=[...section.matchAll(/(\d+) 赢 · (\d+) 平 · (\d+) 输　几何平均 <b>([\d.]+)×/g)]
    assert.equal(summary.length,2)
    for(const [i,ratios] of lists.entries()){
        const [,wins,ties,losses,mean]=summary[i].map(Number)
        assert.deepEqual([wins,ties,losses],[-1,0,1].map(sign=>ratios.filter(v=>Math.sign(v-1)===sign).length))
        close(mean,Math.exp(ratios.reduce((s,v)=>s+Math.log(v),0)/ratios.length),0.005)
    }
}
const split = [...page.matchAll(/<span><strong>[^<]* · (\d+) 项<\/strong>　Lin \/ GDScript ([\d.]+)×　Lin \/ C# ([\d.]+)×/g)]
assert.equal(split.length,2)
for(const [index,group] of split.entries()){
    const subset=measurements.filter(m=>m.group==='A3' && (m.op<=22)===(index===0))
    assert.equal(Number(group[1]),subset.length)
    for(const j of [1,2]){
        const mean=Math.exp(subset.reduce((sum,m)=>sum+Math.log(m.Lin.median_us_per_op/m[languages[j]].median_us_per_op),0)/subset.length)
        close(Number(group[j+1]),mean,0.005)
    }
}
console.log('PASS '+data.run+' / '+cursor+' batches / 40 rows / 8 comparisons / HTML, JSON, CSV')
