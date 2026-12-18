// ADB input tap targets display 0. Avoid other displays and stale windows from
// the previous launch, even when they belong to the same package.
export function focusedGame(displays,pkg) {
    const primary=displays.split(/^[ \t]*Display: mDisplayId=/m).slice(1).find(s=>/^0\b/.test(s))
    const focus=primary?.match(/^[ \t]*mCurrentFocus=(Window\{[^}\n]+\})/m)?.[1]
    if (!focus?.includes(' '+pkg+'/')) throw Error('QA game lost focus. No further input sent.')
    const size=primary.match(/\bcur=(\d+)x(\d+)/)
    return {focus,width:Number(size?.[1]),height:Number(size?.[2])}
}

// The first Godot frame can precede Android's display rotation. Retry the
// measurements only. Never guess a full-screen frame or repeat a tap.
export function gameBounds({focus,width,height},windows,landscape) {
    if (!width || !height || (width>height)!==landscape) return null
    const win=windows.split(/^[ \t]*Window #\d+ /m).slice(1).find(s=>s.startsWith(focus))
    if (!win || !/\bmDisplayId=0\b/.test(win) || /\b(?:isOnScreen|isVisible|mHasSurface)=false\b/.test(win)) return null
    const frame=win.match(/\b(?:mFrame|frame)=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
    if (!frame) return null
    const [left,top,right,bottom]=frame.slice(1).map(Number)
    if (left>=right || top>=bottom || right>width || bottom>height || (right-left>bottom-top)!==landscape) return null
    return [left,top,right,bottom]
}

// A sensor-driven window can rotate between the first frame and a test tap.
// Wait for the latest batch of real UI coordinates to match its actual shape.
export function targetReady(log,target,landscape) {
    const last=log.slice(Math.max(0,log.lastIndexOf('UI_LAYOUT ')))
    const line=last.split('\n').findLast(s=>s.includes('UI_TARGET '+target+' '))
    const match=line?.match(/ (\d+) (\d+)\s*$/)
    return !!match && (+match[1]>+match[2])===landscape
}

// Record only completed layouts after the launch screen settled. Consecutive
// insets and font updates in the same orientation are a single observation.
export function rotationTrace(log,baseline) {
    const result=[]
    let next=null
    for (const line of log.split('\n')) {
        if (line.includes('UI_LAYOUT ')) {
            const layout=line.match(/UI_LAYOUT version=(\d+).* turn=(-?1|0) portrait=(true|false)\s*$/)
            next=layout ? {version:+layout[1],turn:+layout[2],portrait:layout[3]==='true'} : null
        }
        const match=next && line.match(/UI_TARGET \w+ (\d+) (\d+) (\d+) (\d+)\s*$/)
        if (!match || next.version<baseline) continue
        const [x,y,w,h]=match.slice(1).map(Number)
        if (x>=w || y>=h || next.portrait!==(next.turn===0 ? h>w : w>h))
            throw Error('Inconsistent layout or physical target on rotation')
        if (result.at(-1)?.portrait!==next.portrait) result.push({...next,w,h})
    }
    return result
}
