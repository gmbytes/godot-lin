// No DOM or filesystem dependency in the Lin host. Godot consumes one batch per step.
(function (global) {
  "use strict";
  function createLinHost(importModule, decode) {
    let instance;
    let frame = [];
    let response = [];
    let batch = [];
    let next = 1;
    const text = (p, n) => decode(new Uint8Array(instance.exports.memory.buffer, p, n));
    const imports = {env: {
      gd_receive(p, capacity) {
        if (response.length > capacity) return -1;
        new Uint8Array(instance.exports.memory.buffer, p, response.length).set(response);
        return response.length;
      },
      gd_frame(p, n) {
        frame = Array.from(new Int32Array(instance.exports.memory.buffer, p, n));
      },
      gd_lookup(owner, p, n, type) {
        if (owner !== 1 || next >= 256) return 0;
        batch.push(["bind", ++next, text(p, n), type]);
        return next;
      },
      gd_flag(id, key, flag) { batch.push(["flag", id, key, flag]); return 1; },
      gd_label(id, p, n) { batch.push(["text", id, text(p, n)]); return 1; },
      gd_move(id, x, y) { batch.push(["position", id, x, y]); return 1; }
    }};
    return importModule(imports).then(result => {
      instance = result.instance || result;
      return {
        receive(bytes) {
          response = JSON.parse(bytes);
          try { return instance.exports.lin_receive(); }
          finally { response = []; }
        },
        snapshot(kind) {
          frame = [];
          instance.exports.lin_frame(kind);
          return JSON.stringify(frame);
        },
        dispatch(op, first = 0, second = 0) {
          if (op === 0) next = 1;
          batch = [];
          const value = instance.exports.lin_command(op, first, second);
          return JSON.stringify({value, batch});
        }
      };
    });
  }
  global.createLinHost = createLinHost;
})(globalThis);
