// Only injected into the full-Web binding fixture. Read back a frame while
// the Lin probe still owns the stage. No change to the shipped Web template.
(() => {
    const canvas = document.getElementById('canvas')
    const context = canvas.getContext.bind(canvas)
    canvas.getContext = (type,options) => context(type,{...options,preserveDrawingBuffer:true})
    window.observeStage = text => {
        if (text !== 'BINDING_3D mounted') return
        requestAnimationFrame(async () => {
            try {
                const image = document.createElement('canvas')
                image.width = canvas.width
                image.height = canvas.height
                const ctx = image.getContext('2d')
                ctx.drawImage(canvas,0,0)
                // The camera sees the actors at different heights. Measure
                // each silhouette in its own band. The rail and tick marks
                // are much thinner than the sphere.
                const {data} = ctx.getImageData(0,0,image.width,image.height)
                const unit = Math.min(image.width,image.height)
                const left = image.width/2-unit*0.16, right = image.width/2+unit*0.16
                const rows=[0,0,0]
                for (let y=0;y<image.height;y++) {
                    let white=0, amber=0, teal=0
                    for (let x=0;x<image.width;x++) {
                        const i=4*(y*image.width+x)
                        const r=data[i], g=data[i+1], b=data[i+2]
                        if (x<left) {
                            if (r>185 && g>185 && b>185) white++
                        } else if (x<right) {
                            if (r>120 && r>g*1.25 && g>b*1.4) amber++
                        } else if (g>115 && b>95 && g>r*1.5 && b>r*1.4) teal++
                    }
                    if (white>unit*0.04) rows[0]++
                    if (amber>unit*0.07) rows[1]++
                    if (teal>unit*0.08) rows[2]++
                }
                if (rows.some(n=>n<unit*0.08)) throw Error('Missing 3D silhouettes, capsule/cube/sphere rows '+rows)
                const body = await new Promise(resolve=>image.toBlob(resolve))
                if (!body || !(await fetch('/__snapshot/stage_3d',{method:'POST',body})).ok)
                    throw Error('Cannot save 3D snapshot')
            } catch (error) {
                window.linLog('WEB_FAILURE 3D capture '+error)
            }
        })
    }
})()
