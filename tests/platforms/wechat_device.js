// Test-page only. Use fresh Godot and Lin instances on each reload. Nothing is
// read from a developer's WeChat account or from the phone's actual storage.
function check(condition, message) {
    if (!condition) throw Error(message)
}

export function prepare(wx) {
    const pass = Number(sessionStorage.getItem('qa-boot') || 0)
    const waves = new Map()
    const calls = []
    let current
    wx.getStorageSync = key => sessionStorage.getItem(key) || ''
    wx.setStorageSync = (key,text) => sessionStorage.setItem(key,text)
    wx.env = {USER_DATA_PATH:'wxfile://test'}
    const fs = wx.getFileSystemManager()
    fs.writeFileSync = (name,encoded,encoding) => {
        const data = atob(encoded)
        check(encoding==='base64' && name.startsWith(wx.env.USER_DATA_PATH+'/'),'Invalid audio file')
        check(data.startsWith('RIFF') && data.slice(8,16)==='WAVEfmt ' && data.slice(36,40)==='data','Missing WAV header')
        const bytes = Uint8Array.from(data,c=>c.charCodeAt(0))
        const header = new DataView(bytes.buffer)
        check(header.getUint32(4,true)+8===bytes.length && header.getUint32(40,true)+44===bytes.length,'Truncated WAV')
        check(header.getUint16(20,true)===1 && header.getUint16(34,true)===16 && bytes.slice(44).some(b=>b),'Expected non-silent PCM')
        waves.set(name,bytes)
    }
    fs.unlinkSync = name => check(waves.delete(name),'Duplicate sound cleanup')
    wx.getFileSystemManager = () => fs
    wx.createInnerAudioContext = () => current = {
        onEnded(fn) { this.finish=fn },
        onError(fn) { this.error=fn },
        play() {
            check(waves.has(this.src) && this.volume>0 && this.volume<=1,'Missing playable source')
            calls.push('play')
        },
        pause() { calls.push('pause') },
        destroy() { calls.push('destroy') }
    }

    return async ({device,tap,pauseAndResume,report,messages,waitFor,hold,flush}) => {
        const expected=[0,1,2,1][pass]
        check(messages.includes('DEVICE_RESTORE round='+expected),'Bad save on boot '+pass)
        report('WX_QA_RESTORE boot='+pass+' round='+expected)
        if (pass<2) {
            if (hold && pass===1) await hold(0)
            await tap(device.tap)
            await waitFor(device.expect)
            const touch=messages.find(s=>s.startsWith('DEVICE_TOUCH '))
            check(/^DEVICE_TOUCH n=1 voice=[1-9]\d* active=true saved=true round=/.test(touch) &&
                touch.endsWith('round='+(pass+1)),'Touch, sound or save failed')
            await pauseAndResume()
            const events=messages.filter(s=>s.startsWith('DEVICE_LIFECYCLE '))
            check(events.length===2 && events[0].startsWith('DEVICE_LIFECYCLE hidden=true resumes=0 ') &&
                events[1]===events[0].replace('hidden=true resumes=0','hidden=false resumes=1'),'Background changed game state')
            current.finish()
            check(calls.join(',')==='play,pause,play,destroy' && !waves.size,'Audio resume or cleanup failed')
            if (hold) await hold(pass===1 ? 1 : -1)
            await tap(device.resume_tap)
            await waitFor(device.after)
            report('WX_QA_TOUCH_AUDIO_SAVE_RESUME boot='+pass)
        } else if (pass===2) {
            const primary = Object.keys(sessionStorage).find(key=>key.endsWith('/device_check.json'))
            check(primary && sessionStorage.getItem(primary+'.bak'),'Missing device save backup')
            sessionStorage.setItem(primary,'damaged')
        } else {
            report('WX_QA_DONE')
            return
        }
        await flush()
        sessionStorage.setItem('qa-boot',String(pass+1))
        location.reload()
    }
}
