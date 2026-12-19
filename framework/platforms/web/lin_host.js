// 场景协议由绑定子模块提供。宿主只管理本次游戏的 WASM 实例、快照和服务消息。
(function (global) {
  "use strict";
  // Only this boundary knows wx.request and wx.env.USER_DATA_PATH. Decisions,
  // signature checks, cache policy and transaction recovery stay in Lin.
  function mobileIO(api, text, getBytes, putBytes) {
    const maxBytes = 16777216;
    const jobs = new Map();
    let serial = 0;
    function close(id) {
      const job = jobs.get(id);
      if (!job) return;
      jobs.delete(id);
      if (!job.status) {
        try { job.task?.abort(); } catch (_) {}
      }
    }
    function begin(url, limit, timeout) {
      if (!api.request || !url || limit <= 0 || limit > maxBytes || timeout < 1 ||
          timeout > 60000 || serial === 2147483647) return 0;
      const id = ++serial;
      const job = {status:0, task:null, bytes:null};
      jobs.set(id, job);
      function finish(status, bytes = null) {
        if (jobs.get(id) !== job || job.status) return;
        job.status = status;
        job.bytes = bytes;
      }
      try {
        job.task = api.request({
          url, method:"GET", timeout, dataType:"other", responseType:"arraybuffer", enableCache:false,
          success({statusCode, data}) {
            if (statusCode !== 200) {
              finish(Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : -1);
            } else if (!(data instanceof ArrayBuffer) || data.byteLength > limit) {
              finish(-3);
            } else {
              finish(200, data);
            }
          },
          fail: () => finish(-1)
        });
        job.task?.onHeadersReceived?.(({header}) => {
          if (jobs.get(id) !== job || job.status || !header) return;
          for (const name of Object.keys(header)) {
            if (name.toLowerCase() === "content-length" && Number(header[name]) > limit) {
              finish(-3);
              try { job.task.abort(); } catch (_) {}
              break;
            }
          }
        });
      } catch (_) { finish(-1); }
      return id;
    }
    function path(slot) {
      const raw = text(slot);
      const prefix = "user://lin/";
      if (!raw.startsWith(prefix) || raw.length > 1024 || !api.env?.USER_DATA_PATH) return "";
      const rel = raw.slice(prefix.length).replace(/\/$/, "");
      if (!rel || !rel.split("/").every(part => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part))) return "";
      return api.env.USER_DATA_PATH + "/lin/" + rel;
    }
    return {
      request(op, id, limit, timeout) {
        if (op === 1) return begin(text(id), limit, timeout);
        const job = jobs.get(id);
        if (op === 2) return job ? job.status : -1;
        if (op === 3 && job?.status === 200) return putBytes(job.bytes);
        if (op === 4) close(id);
        return 0;
      },
      file(op, slot, other, limit) {
        const name = path(slot);
        if (!name) return 0;
        try {
          const fs = api.getFileSystemManager();
          if (op === 1) return fs.statSync(name, false).isFile() ? 1 : 0;
          if (op === 2) {
            const info = fs.statSync(name, false);
            if (!info.isFile() || info.size <= 0 || info.size > limit || limit > maxBytes) return 0;
            const data = fs.readFileSync(name);
            return data instanceof ArrayBuffer && data.byteLength === info.size ? putBytes(data) : 0;
          }
          // A private-file preload verifies the size before the first read.
          // Ranges are in bytes. Reject runtimes that silently ignore them.
          if (op === 7 || op === 8) {
            const info = fs.statSync(name, false);
            if (!info.isFile() || !Number.isSafeInteger(info.size) || info.size < 1 || info.size > maxBytes) return 0;
            if (op === 7) return info.size;
            if (!Number.isInteger(other) || other < 0 || !Number.isInteger(limit) ||
                limit < 1 || limit > 1048576 || other > info.size - limit) return 0;
            const part = fs.readFileSync(name, undefined, other, limit);
            return part instanceof ArrayBuffer && part.byteLength === limit ? putBytes(part) : 0;
          }
          if (op === 3) {
            try { fs.mkdirSync(name, true); }
            catch (_) { if (!fs.statSync(name, false).isDirectory()) return 0; }
          } else if (op === 4) fs.unlinkSync(name);
          else if (op === 5) {
            const dest = path(other);
            if (!dest) return 0;
            fs.renameSync(name, dest);
          } else if (op === 6) {
            const bytes = getBytes(other);
            if (!bytes) return 0;
            fs.writeFileSync(name, bytes);
          } else return 0;
          return 1;
        } catch (_) { return 0; }
      },
      close() { for (const id of jobs.keys()) close(id); }
    };
  }

  // Minigames run without IDBFS or the browser's AudioContext.
  // The mini-game export uses resize policy 0. Keep the framebuffer and the
  // CSS-sized input target in sync, including resize while the app was hidden.
  function miniViewport(api) {
    const adapter = typeof GameGlobal !== "undefined" && GameGlobal.__adapter;
    if (!adapter?.canvas || !adapter.window) return null;
    const {canvas, window: view} = adapter;
    let active = true;
    let rect;
    function update(event) {
      if (!active) return;
      const m = api.getWindowInfo?.() || api.getSystemInfoSync?.() || {};
      const size = event?.size || event;
      const w = size?.windowWidth ?? m.windowWidth;
      const h = size?.windowHeight ?? m.windowHeight;
      const d = m.pixelRatio || view.devicePixelRatio || 1;
      if (![w,h,d].every(n=>Number.isFinite(n) && n > 0)) return;
      const bw = Math.round(w*d), bh = Math.round(h*d);
      if (rect && rect.width === w && rect.height === h && view.devicePixelRatio === d &&
          canvas.width === bw && canvas.height === bh) return;
      rect = {left:0,top:0,right:w,bottom:h,x:0,y:0,width:w,height:h};
      canvas.getBoundingClientRect = () => rect;
      canvas.clientWidth = view.innerWidth = view.screen.width = w;
      canvas.clientHeight = view.innerHeight = view.screen.height = h;
      view.devicePixelRatio = d;
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      view.dispatchEvent({type:"resize", target:view});
    }
    update();
    api.onWindowResize?.(update);
    return {
      update, close() { active = false; api.offWindowResize?.(update); }
    };
  }
  // Only an opted-in Lin client reads the accelerometer. Keep one transient
  // sample, never send it to storage, diagnostics or the network.
  function miniGravity(api) {
    const sample = {time:0, x:0, y:0};
    let listener, requested = false, suspended = false;
    function stop() {
      const previous = listener;
      listener = null;
      sample.time = sample.x = sample.y = 0;
      if (!previous) return;
      try { api.offAccelerometerChange(previous); } catch (_) {}
      try { api.stopAccelerometer({fail() {}}); } catch (_) {}
    }
    function start() {
      if (suspended || listener || !api.startAccelerometer || !api.stopAccelerometer ||
          !api.onAccelerometerChange || !api.offAccelerometerChange) return;
      const receive = event => {
        if (listener !== receive || !Number.isFinite(event?.x) || !Number.isFinite(event?.y)) return;
        sample.x = event.x;
        sample.y = event.y;
        sample.time = Date.now();
      };
      listener = receive;
      try {
        api.startAccelerometer({
          interval:"ui",
          success() {
            if (listener !== receive) return;
            try { api.onAccelerometerChange(receive); } catch (_) { stop(); }
          },
          fail() { if (listener === receive) stop(); }
        });
      } catch (_) { stop(); }
    }
    return {
      read() {
        if (!requested) { requested = true; start(); }
        return sample;
      },
      suspend() { suspended = true; stop(); },
      resume() { suspended = false; if (requested) start(); }
    };
  }
  function mobileServices(api, io, visibility) {
    if (!api) return null;
    const players = new Map();
    const gravity = miniGravity(api);
    const key = (slot, backup) => "godot-lin/" + slot + (backup ? ".bak" : "");
    const service = {
      io, gravity, hidden: false, lifecycle: !!(api.onHide && api.onShow),
      read(slot, backup) {
        try {
          const data = api.getStorageSync(key(slot, backup));
          return typeof data === "string" ? data : "";
        } catch (_) { return ""; }
      },
      write(slot, value, previous) {
        try {
          if (previous) api.setStorageSync(key(slot, true), previous);
          api.setStorageSync(key(slot, false), value);
          return service.read(slot, false) === value;
        } catch (_) { return false; }
      },
      play(id, encoded, gain) {
        if (!api.createInnerAudioContext || !api.env || players.has(id)) return false;
        const fs = api.getFileSystemManager();
        const path = api.env.USER_DATA_PATH + "/lin-voice-" + id + ".wav";
        try {
          fs.writeFileSync(path, encoded, "base64");
          const audio = api.createInnerAudioContext();
          players.set(id, {audio, path, paused:false});
          audio.onEnded(() => service.stop(id));
          audio.onError(() => service.stop(id));
          audio.volume = gain;
          audio.src = path;
          audio.play();
          return true;
        } catch (_) {
          if (players.has(id)) service.stop(id);
          else { try { fs.unlinkSync(path); } catch (_) {} }
          return false;
        }
      },
      playing(id) { return players.has(id); },
      volume(id, value) {
        const p = players.get(id);
        if (p) p.audio.volume = value;
      },
      pause(id, value) {
        const p = players.get(id);
        if (!p || p.paused === value) return;
        p.paused = value;
        if (value) p.audio.pause();
        else if (!service.hidden) p.audio.play();
      },
      stop(id) {
        const p = players.get(id);
        if (!p) return;
        players.delete(id);
        try { p.audio.destroy(); } finally {
          try { api.getFileSystemManager().unlinkSync(p.path); } catch (_) {}
        }
      }
    };
    // Mini games can suspend requestAnimationFrame immediately. Deliver the
    // transition here so Lin can pause input, timers and voices before that.
    function change(hidden) {
      if (service.hidden === hidden) return;
      service.hidden = hidden;
      if (hidden) gravity.suspend();
      else gravity.resume();
      visibility(hidden);
    }
    const hide = () => change(true);
    const viewport = miniViewport(api);
    const show = () => { viewport?.update(); change(false); };
    if (service.lifecycle) {
      api.onHide(hide);
      api.onShow(show);
    }
    service.close = () => {
      if (service.lifecycle) {
        api.offHide?.(hide);
        api.offShow?.(show);
      }
      viewport?.close();
      gravity.suspend();
      io.close();
      for (const id of players.keys()) service.stop(id);
    };
    return service;
  }
  function createLinHost(importModule, decode) {
    let instance;
    let frame = [];
    let game;
    let engine, scratch = 0, reserved = 0;
    const memory = () => instance.exports.memory.buffer;
    // Scratch storage lives on the Godot heap. Reacquire the views after any WASM call.
    function reserve(bytes) {
      if (!Number.isInteger(bytes) || bytes < 0 || bytes > 16777216) throw Error("Invalid ABI copy length");
      if (bytes > reserved || !scratch) {
        if (scratch) engine.free(scratch);
        reserved = Math.max(bytes,4096);
        scratch = engine.alloc(reserved);
        if (!scratch) throw Error("Cannot reserve Godot scratch memory");
      }
      return scratch;
    }
    const copyIn = (dst,src,n) => new Uint8Array(engine.memory(),dst,n).set(new Uint8Array(memory(),src>>>0,n));
    function valueText(id) {
      const size = engine.get(id,4,0,0);
      if (size < 0 || size > 1048576) return "";
      const p = reserve(size);
      if (engine.get(id,4,p,size) !== size) return "";
      return decode(new Uint8Array(engine.memory(),p,size));
    }
    function getBytes(slot) {
      const size = engine.get(slot,29,0,0);
      if (size <= 0 || size > 16777216) return null;
      const p = reserve(size);
      if (engine.get(slot,29,p,size) !== size) return null;
      return new Uint8Array(engine.memory(),p,size).slice().buffer;
    }
    function putBytes(bytes) {
      const p = reserve(bytes.byteLength);
      new Uint8Array(engine.memory(),p,bytes.byteLength).set(new Uint8Array(bytes));
      return engine.put(29,p,bytes.byteLength);
    }
    function valueFromText(text) {
      if (!text) return 0;
      let bytes;
      if (typeof TextEncoder === "function") bytes = new TextEncoder().encode(text);
      else {
        const raw = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_,hex) => String.fromCharCode(parseInt(hex,16)));
        bytes = Uint8Array.from(raw,c => c.charCodeAt(0));
      }
      if (bytes.length > 1048576) return 0;
      const p = reserve(bytes.length);
      new Uint8Array(engine.memory(),p,bytes.length).set(bytes);
      return engine.put(4,p,bytes.length);
    }
    // One coherent reading in CSS / mini-game units per Lin measurement.
    const screenValues = new Float64Array(14);
    function screenValue(index) {
      if (index === 11) {
        const sample = game.mobile?.gravity.read();
        screenValues[11] = sample?.time || 0;
        screenValues[12] = sample?.x || 0;
        screenValues[13] = sample?.y || 0;
      }
      if (index === 0) {
        screenValues.fill(0);
        if (typeof wx !== "undefined") {
          const info = wx.getWindowInfo?.() || wx.getSystemInfoSync?.() || {};
          const area = info.safeArea, menu = wx.getMenuButtonBoundingClientRect?.();
          const w = info.windowWidth || 0, h = info.windowHeight || 0;
          screenValues[0] = w;
          screenValues[10] = (info.fontSizeSetting || 16)/16;
          if (area && area.right > area.left && area.bottom > area.top)
            screenValues.set([area.left,area.top,Math.max(0,w-area.right),Math.max(0,h-area.bottom)],1);
          if (menu && menu.width > 0 && menu.height > 0)
            screenValues.set([menu.left,menu.top,menu.width,menu.height],5);
        } else if (typeof document !== "undefined") {
          const canvas = document.getElementById("canvas");
          if (canvas && typeof getComputedStyle === "function") {
            const style = getComputedStyle(canvas);
            const rect = canvas.getBoundingClientRect();
            screenValues[0] = rect.width;
            const view = global.visualViewport;
            if (view && view.scale === 1 && document.activeElement?.matches?.("input,textarea,[contenteditable]"))
              screenValues[9] = Math.max(0, rect.bottom - view.offsetTop - view.height);
            screenValues[10] = (parseFloat(getComputedStyle(document.documentElement).fontSize)||16)/16;
            screenValues.set(["left","top","right","bottom"].map(k=>parseFloat(style.getPropertyValue("--safe-"+k))||0),1);
          }
        }
      }
      return Number.isFinite(screenValues[index]) ? screenValues[index] : 0;
    }
    // Version 1. Each argument is three little-endian words in Lin memory:
    // Variant.Type, byte offset or borrowed slot, and byte length (-1 for a slot).
    // Godot owns every object and temporary Variant. No pointer crosses heaps.
    const widths = [0,1,8,8,0,8,8,16,16,12,12,24,16,16,16,16,24,36,48,64,16];
    function putLin(kind,p,n) {
      const target = reserve(n);
      copyIn(target,p,n);
      return engine.put(kind,target,n);
    }
    function putAscii(p,text) {
      const bytes = new Uint8Array(engine.memory(),p,text.length);
      for (let i=0; i<text.length; i++) bytes[i] = text.charCodeAt(i);
    }
    function typedCall(version,index,owner,ownerSize,name,length,args,count,returns,dest) {
      if (version !== 1 || !engine || index === 0 || index < -2 || count < 0 ||
          count > (index === -2 ? 14 : 16) || returns < -1 || returns > 38 ||
          ownerSize <= 0 || ownerSize > 256 || length <= 0 || length > 256) return 0;
      const bytes = memory().byteLength;
      const width = widths[returns] || 0;
      if (!owner || !name || (owner>>>0)+ownerSize > bytes || (name>>>0)+length > bytes ||
          (count && !args) || (args & 3) || (args>>>0)+12*count > bytes ||
          (dest && (!width || (dest>>>0)+width > bytes))) return 0;
      const mark = engine.top();
      let keep = mark;
      try {
        // Static calls go through Godot's ClassDB with the class and method
        // names as the two leading StringName arguments.
        const stat = index === -2;
        const slots = new Int32Array(16);
        let argc = 0;
        if (stat) {
          const p = reserve(7);
          putAscii(p,"ClassDB");
          index = engine.put(-1,p,7);
          slots[argc++] = putLin(21,owner,ownerSize);
          slots[argc++] = putLin(21,name,length);
          if (!slots[0] || !slots[1]) return 0;
        } else if (index === -1) index = putLin(-1,owner,ownerSize);
        if (index <= 0) return 0;
        const receiver = engine.type(index);
        if (receiver !== 24) {
          if (receiver !== 27 && receiver !== 28) return 0;
          const type = decode(new Uint8Array(memory(),owner>>>0,ownerSize));
          if (type !== (receiver === 28 ? "Array" : "Dictionary")) return 0;
        }
        const frame = new Int32Array(memory(),args>>>0,count*3);
        for (let i=0; i<frame.length; i+=3) {
          const kind = frame[i], data = frame[i+1], size = frame[i+2];
          if (kind < 0 || kind > 38) return 0;
          if (size === -1) {
            if (data <= 0 || data > mark || (kind && kind < 23)) return 0;
            const actual = engine.type(data);
            if (actual < 0 || (kind && actual !== kind && !(kind === 24 && actual === 0))) return 0;
            slots[argc++] = data;
          } else {
            const text = kind === 4 || kind === 21 || kind === 22;
            if (size < 0 || size > 16777216 || (size && !data) || (data>>>0)+size > bytes ||
                (!text && (!widths[kind] || widths[kind] !== size))) return 0;
            const slot = putLin(kind,data,size);
            if (!slot) return 0;
            slots[argc++] = slot;
          }
        }
        const p = reserve(320);
        if (stat) {
          const method = "class_call_static";
          length = method.length;
          putAscii(p,method);
        } else copyIn(p,name,length);
        new Int32Array(engine.memory(),p+256,16).set(slots);
        const value = engine.call(index,p,length,p+256,argc);
        if (value <= mark) return 0;
        if (returns === -1) return 1;
        const actual = engine.type(value);
        if (actual < 0 || (returns && actual !== returns && !(returns === 24 && actual === 0))) return 0;
        if (dest) {
          // The engine call can re-enter Lin or grow either memory.
          const src = reserve(width);
          if (engine.get(value,returns,src,width) !== width) return 0;
          new Uint8Array(memory(),dest>>>0,width).set(new Uint8Array(engine.memory(),src,width));
          return 1;
        }
        // Compact arguments down to one borrowed return slot when possible.
        if (value === mark+1) { keep = value; return value; }
        const ticket = engine.keep(value);
        // All persistent slots may be in use. Dispatch already happened, so
        // preserve the result and its arguments until the caller's ReleaseTo.
        // Losing a newly created Node here would leave it detached forever.
        if (!ticket) { keep = value; return value; }
        try {
          engine.pop(mark);
          const ptr = reserve(4);
          new Int32Array(engine.memory(),ptr,1)[0] = ticket;
          const slot = engine.put(-2,ptr,4);
          if (slot !== mark+1) return 0;
          keep = slot;
          return slot;
        } finally { engine.drop(ticket); }
      } finally { engine.pop(keep); }
    }
    const imports = {env: {
      gd_screen: screenValue,
      gd_mobile: () => game.mobile && typeof wx.getStorageSync === "function" ? 1 : 0,
      gd_request: (op,id,limit,timeout) => game.mobile?.io.request(op,id,limit,timeout) || 0,
      gd_files: (op,path,other,limit) => game.mobile?.io.file(op,path,other,limit) || 0,
      gd_storage(op,key,data,old) {
        if (!game.mobile) return 0;
        const name = valueText(key);
        if (!name) return 0;
        if (op === 3) return game.mobile.write(name,valueText(data),valueText(old)) ? 1 : 0;
        return valueFromText(game.mobile.read(name,op === 2));
      },
      gd_audio(op,id,data,gain) {
        const voice = game.mobile;
        if (!voice) return 0;
        if (op === 1) return voice.play(id,valueText(data),gain) ? 1 : 0;
        if (op === 2) return voice.playing(id) ? 1 : 0;
        if (op === 3) voice.stop(id);
        if (op === 4) voice.volume(id,gain);
        if (op === 5) voice.pause(id,gain !== 0);
        return 1;
      },
      gd_build(p,n) {
        if (!/^[0-9a-f]{64}$/.test(game.build) || n < 64) return 0;
        const target = new Uint8Array(memory(),p>>>0,64);
        for (let i=0; i<64; i++) target[i] = game.build.charCodeAt(i);
        return 64;
      },
      gd_test: () => game.test ? 1 : 0,
      gd_log(p,n) { (game.log || global.linLog || console.log)(decode(new Uint8Array(memory(),p>>>0,n))); },
      gd_top: () => engine.top(),
      gd_pop: mark => engine.pop(mark),
      gd_type: index => engine.type(index),
      gd_keep: index => engine.keep(index),
      gd_drop: ticket => engine.drop(ticket),
      gd_signal: (...args) => engine.signal(...args),
      gd_command(op,param) { instance.exports.lin_command(op,param,0); return 1; },
      gd_put: putLin,
      gd_typed: typedCall,
      gd_get(index,kind,p,n) {
        const src = reserve(n);
        const size = engine.get(index,kind,src,n);
        if (size > 0 && size <= n)
          new Uint8Array(memory(),p>>>0,size).set(new Uint8Array(engine.memory(),src,size));
        return size;
      },
      gd_callv(index,name,n,slots,count) {
        if (n <= 0 || n > 256 || count < 0 || count > 16) return 0;
        const dest = reserve(320);
        copyIn(dest,name,n);
        copyIn(dest+256,slots,count*4);
        return engine.call(index,dest,n,dest+256,count);
      },
      gd_frame(p, n) {
        frame = Array.from(new Int32Array(instance.exports.memory.buffer, p, n));
      },
    }};
    return importModule(imports).then(result => {
      instance = result.instance || result;
      let ready = false;
      const mobile = () => typeof wx === "undefined" ? null : mobileServices(wx, mobileIO(wx, valueText, getBytes, putBytes), hidden => {
        if (ready) instance.exports.lin_notify(hidden ? 2015 : 2014,0,0);
      });
      game = {
        mobile: mobile(),
        attach(exports) {
          engine = exports;
          if (typeof engine.call !== "function") throw Error("Missing LinHost Variant ABI");
        },
        notify(what,first,second) {
          // In WeChat the synthetic DOM blur/focus can be absent or delayed.
          // Use only wx.onHide/onShow there. Browsers keep Godot notifications.
          if (what >= 2014 && what <= 2017 && game.mobile?.lifecycle) return;
          if (what === 13 && !game.mobile) game.mobile = mobile();
          try {
            instance.exports.lin_notify(what,first,second);
            if (what === 13) {
              ready = true;
              if (game.mobile?.hidden) instance.exports.lin_notify(2015,0,0);
            }
          } finally {
            if (what === 11) {
              ready = false;
              game.mobile?.close();
              game.mobile = null;
              if (scratch) { engine.free(scratch); scratch = 0; reserved = 0; }
            }
          }
        },
        snapshot(kind) {
          frame = [];
          instance.exports.lin_frame(kind);
          return JSON.stringify(frame);
        },
        dispatch(op, first = 0, second = 0) {
          return instance.exports.lin_command(op, first, second);
        }
      };
      return game;
    });
  }
  global.createLinHost = createLinHost;
})(globalThis);
