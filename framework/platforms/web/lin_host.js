// 场景协议由绑定子模块提供。宿主只管理本次游戏的 WASM 实例、快照和服务消息。
(function (global) {
  "use strict";
  function createLinHost(importModule, decode) {
    let instance;
    let frame = [];
    let response = [];
    const scene = global.createGodotBindingHost(() => instance.exports.memory.buffer, decode);
    const imports = {env: {
      ...scene.imports,
      gd_receive(p, capacity) {
        if (response.length > capacity) return -1;
        new Uint8Array(instance.exports.memory.buffer, p, response.length).set(response);
        return response.length;
      },
      gd_frame(p, n) {
        frame = Array.from(new Int32Array(instance.exports.memory.buffer, p, n));
      },
    }};
    return importModule(imports).then(result => {
      instance = result.instance || result;
      return {
        install: scene.install,
        reply: scene.reply,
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
          if (op === 0) scene.reset();
          return scene.run(() => instance.exports.lin_command(op, first, second));
        }
      };
    });
  }
  global.createLinHost = createLinHost;
})(globalThis);
