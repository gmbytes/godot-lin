// Pure statistics shared by the offline result viewer and the automated test.
export function quantile(values, p = 0.5) {
    const sorted = [...values].sort((a,b) => a-b)
    const pos = (sorted.length-1)*p, low = Math.floor(pos)
    return sorted[low] + (sorted[Math.ceil(pos)]-sorted[low])*(pos-low)
}

export function geometric(values) {
    return Math.exp(values.reduce((s,x) => s+Math.log(x),0)/values.length)
}

function summarize(values) {
    return {median:quantile(values), q1:quantile(values,.25), q3:quantile(values,.75), values}
}

// A descriptive repeatability rule, not a confidence interval. Each pair shares a process and round.
export function verdict(a,b,perProcess) {
    if (a.length < 3*perProcess || a.length < 6) return 0
    const ratios = a.map((n,i) => n/b[i])
    const direction = quantile(a) < quantile(b) ? -1 : 1
    if (direction < 0 ? quantile(ratios,.75) >= 1 : quantile(ratios,.25) <= 1) return 0
    for (let i = 0; i < a.length; i += perProcess) {
        if ((quantile(ratios.slice(i,i+perProcess))-1)*direction <= 0) return 0
    }
    return direction
}

export function analyze(data, flavor) {
    const runs = data.runs.filter(r => r.flavor === flavor).sort((a,b) => a.process-b.process)
    const languages = flavor === 'managed' ? ['gd','lin','cs'] : ['gd','lin']
    const map = fn => Object.fromEntries(languages.map(k => [k,fn(k)]))
    const rounds = runs.flatMap(run => Array.from({length:run.rounds},(_,t) =>
        run.rows.filter(r => r.round===t).sort((a,b) => a.id-b.id)))
    const perProcess = runs[0].rounds
    const metrics = data.cases.map(item => {
        const samples = rounds.map(r => r[item.id])
        const times = map(k => summarize(samples.map(s => s.samples[k].us/s.n)))
        const fastest = languages.reduce((a,b) => times[a].median < times[b].median ? a : b)
        const winner = languages.every(k => k===fastest ||
            verdict(times[fastest].values,times[k].values,perProcess) === -1) ? fastest : ''
        const pair = map(k => verdict(times.lin.values,times[k].values,perProcess))
        const ratio = map(k => times.lin.median/times[k].median)
        return {...item,count:samples[0].n,times,ratio,winner,pair}
    })
    const group = items => ({
        items, geo:map(k => geometric(items.map(item => item.ratio[k]))),
        counts:map(k => [-1,0,1].map(v => items.filter(item => item.pair[k]===v).length))
    })
    const groups = [...new Set(metrics.map(m => m.group))].map(id =>
        ({id, ...group(metrics.filter(m => m.group===id))}))
    const totals = map(k => summarize(rounds.map(r => r.reduce((s,item) => s+item.samples[k].us,0)/1e6)))
    return {runs,languages,groups,metrics,totals,all:group(metrics),rounds:rounds.length}
}
