// A target is logged in physical viewport pixels by the same layout that painted it.
// Older projects may still supply design points and use centered "keep" stretching.
export function resolveTap(step,log,width,height,w=width,h=height) {
    let x,y
    if (typeof step?.target==='string' && /^[a-z0-9_]+$/.test(step.target)) {
        const line=String(log).split('\n').findLast(entry=>entry.includes('UI_TARGET '+step.target+' '))
        const m=line?.match(/UI_TARGET [a-z0-9_]+ (\d+) (\d+) (\d+) (\d+)\s*$/)
        if (!m) throw Error('Missing layout target '+step.target)
        const [left,top,vw,vh]=m.slice(1).map(Number)
        if (!vw || !vh || (vw>vh)!==(width>height)) throw Error('Unexpected viewport for '+step.target)
        x=left*width/vw
        y=top*height/vh
    } else if (Array.isArray(step) && step.length===2 && step.every(Number.isFinite)) {
        const scale=Math.min(width/w,height/h)
        if (step[0]<0 || step[0]>=w || step[1]<0 || step[1]>=h) throw Error('Point outside design')
        x=width/2+(step[0]-w/2)*scale
        y=height/2+(step[1]-h/2)*scale
    }
    x=Math.round(x)
    y=Math.round(y)
    if (!(x>=0 && x<width && y>=0 && y<height)) throw Error('Tap outside viewport')
    return [x,y]
}
