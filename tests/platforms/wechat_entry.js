// Evaluate the exported game.js and all its imports up to the engine subpackage
// handoff. Rendering, network and host lifecycle are stubs in this Node test.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const checkTargets = require("./wechat_targets");

const folder = fs.realpathSync(process.argv[2]);
const noOp = () => {};
const metrics = () => ({windowWidth: 960, windowHeight: 540, pixelRatio: 1, platform: "devtools"});
const createCanvas = () => {
  const context = new Proxy({
    drawingBufferWidth: 960, drawingBufferHeight: 540,
    getShaderParameter: () => true, getProgramParameter: () => true,
    getAttribLocation: () => 1, measureText: () => ({width: 18}),
    createLinearGradient: () => ({addColorStop: noOp}),
    createBuffer: () => ({}), createProgram: () => ({}), createShader: () => ({}), createTexture: () => ({}),
  }, {get(target, key) {return key in target ? target[key] : noOp;}});
  return {width: 960, height: 540, getContext: () => context};
};

async function run(readOnly) {
  const bytes = fs.readFileSync(path.join(folder, "lin.wasm"));
  const digest = crypto.createHash("sha256").update(bytes).digest("hex");
  const events = [];
  const errors = [];
  let finish;
  const handoff = new Promise(resolve => {finish = resolve;});
  // Force the exported adapter to use its proxy. Some WeChat hosts cannot
  // replace the native canvas or getContext with writable properties.
  const nativeCanvas = createCanvas();
  const host = {canvas: nativeCanvas};
  if (readOnly) {
    const nativeGetContext = nativeCanvas.getContext;
    Object.defineProperty(nativeCanvas, "getContext", {get: () => nativeGetContext, configurable: false});
    Object.defineProperty(host, "canvas", {get: () => nativeCanvas, configurable: false});
  }
  const touch = {};
  let randomRequests = 0;
  const randomApi = { getRandomValues({length, success}) {
    ++randomRequests;
    // 固定序列只用于测试偏移量、重复消费和异步补充。
    const randomValues = Uint8Array.from({length}, (_, i) => (i + randomRequests) & 255).buffer;
    setTimeout(() => success({randomValues}), 0);
  }};
  const sandbox = {
    GameGlobal: host, TextDecoder, TextEncoder, setTimeout, clearTimeout, setInterval, clearInterval,
    performance, requestAnimationFrame: noOp, cancelAnimationFrame: noOp,
    console: {log:noOp, info:noOp, debug:noOp, warn:noOp, error(...args) {
      errors.push(args.join(" "));
      finish();
    }},
    WXWebAssembly: {async instantiate(name, imports) {
      events.push(name);
      assert.equal(name, "lin.wasm");
      const loaded = await WebAssembly.instantiate(bytes, imports);
      events.push("lin initialized");
      return loaded;
    }},
    wx: {createCanvas, createImage: () => ({complete: true, width: 960, height: 540}),
      ...(readOnly ? {getUserCryptoManager: () => randomApi} : randomApi),
      getSystemInfoSync: metrics, getWindowInfo: metrics,
      onTouchStart: fn => {touch.start = fn;}, onTouchEnd: fn => {touch.end = fn;},
      onTouchMove: noOp, onTouchCancel: noOp,
      onShow: noOp, onHide: noOp, onError: noOp, getFileSystemManager: () => ({}),
      loadSubpackage({name}) {
        events.push(name);
        assert.equal(host.LinGame.build, digest);
        assert.equal(host.LinGame, host.__adapter.window.LinGame);
        finish();
        // Real WebGL execution of the engine is covered independently in Chrome.
      }
    }
  };
  Object.defineProperty(sandbox, "document", {value: Object.freeze({})});
  const context = vm.createContext(sandbox);
  const modules = new Map();
  function load(file) {
    if (!file.endsWith(".js")) file += ".js";
    const absolute = fs.realpathSync(file);
    assert(absolute.startsWith(folder + path.sep), "unexpected import outside package");
    if (!modules.has(absolute)) {
      const source = fs.readFileSync(absolute, "utf8");
      modules.set(absolute, new vm.SourceTextModule(source, {identifier: absolute, context}));
    }
    return modules.get(absolute);
  }
  const entry = load(path.join(folder, "game.js"));
  await entry.link((request, parent) => {
    assert(request.startsWith("."), "only local imports expected");
    return load(path.resolve(path.dirname(parent.identifier), request));
  });
  const timeout = setTimeout(finish, 5000);
  try {
    await entry.evaluate({timeout:5000});
    await handoff;
    assert.deepEqual(errors, []);
    assert.deepEqual(events, ["lin.wasm","lin initialized","engine"]);
    assert.equal(typeof host.Engine, "function");
    assert.equal(randomRequests, 1);
    assert.equal(sandbox.crypto, undefined);
    const engineCrypto = host.__adapter.window.crypto;
    const view = new Uint8Array(7);
    engineCrypto.getRandomValues(view.subarray(1, 3));
    engineCrypto.getRandomValues(view.subarray(4, 6));
    assert.deepEqual([...view], [0, 1, 2, 0, 3, 4, 0]);
    engineCrypto.getRandomValues(new Uint8Array(65536 - 4));
    assert.throws(() => engineCrypto.getRandomValues(new Uint8Array(1)), /exhausted/);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(randomRequests, 2);
    assert.equal(engineCrypto.getRandomValues(new Uint8Array(1))[0], 2);
    const canvas = host.__adapter.canvas;
    assert.equal(canvas !== nativeCanvas, readOnly);
    // Godot 4.8 在初始化输入法时会向画布的父节点添加元素。
    const doc = host.__adapter.document;
    assert.equal(canvas.parentElement, doc.body);
    const ime = doc.createElement("div");
    canvas.parentElement.appendChild(ime);
    assert.equal(ime.parentNode, doc.body);
    doc.body.removeChild(ime);
    checkTargets(path.join(folder, "js/libs/godot.js"), host.__adapter);
    const received = [];
    for (const name of ["touchstart", "touchend", "mousedown", "mouseup"]) {
      canvas.addEventListener(name, event => received.push(event.type));
    }
    const changedTouches = [{identifier: 0, clientX: 440, clientY: 310}];
    touch.start({changedTouches, touches: changedTouches});
    touch.end({changedTouches, touches: []});
    assert.deepEqual(received, ["touchstart", "touchend"]);
    assert.deepEqual(errors, []);
    assert.equal(typeof host.LinGame.attach, "function");
    assert.equal(host.LinGame.dispatch(0), -1, "No game state before Godot is ready");
    console.log("PASS exported game.js with " + modules.size + " local modules, Lin WASM before engine subpackage, single touch pair on " +
      (readOnly ? "proxy" : "native") + " canvas (Node stub)");
  } finally {
    clearTimeout(timeout);
  }
}
run(false).then(() => run(true)).catch(error => {console.error(error); process.exitCode = 1;});
