// Run the exported Emscripten target lookup and WebGL call with a non-DOM
// host document, as in WeChat DevTools. Mock only the WASM heap and GL driver.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function checkTargets(file, adapter) {
  const source = fs.readFileSync(file, "utf8");
  function section(start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + 1);
    assert(from >= 0 && to > from, "unexpected Emscripten glue near " + start);
    return source.slice(from, to);
  }
  const script = new vm.Script(
    section("var maybeCStringToJsString=", "var _emscripten_set_main_loop=") +
    section("var _emscripten_webgl_do_create_context=", "var _emscripten_webgl_destroy_context="),
    {filename: "godot.js"}
  );
  const hostDocument = Object.freeze({});
  const surface = adapter.canvas;
  const loaderGL = surface.getContext("webgl2");
  assert(loaderGL);
  const heap = new ArrayBuffer(128);
  const environment = {
    GameGlobal: {__adapter: adapter}, window: Object.freeze({}),
    HEAP8: new Int8Array(heap), HEAP32: new Int32Array(heap),
    webglPowerPreferences: ["default"],
    UTF8ToString(ptr) { assert.equal(ptr, 96); return "#canvas"; },
    GL: {createContext(canvas, options) {
      assert.equal(canvas, surface, "must reuse the loader canvas, including any proxy");
      assert.equal(options.majorVersion, 2);
      assert.equal(canvas.getContext("webgl2"), loaderGL);
      return 42;
    }}
  };
  Object.defineProperty(environment, "document", {value: hostDocument});
  environment.HEAP32[(8 + 16) / 4] = 2;
  script.runInNewContext(environment, {timeout: 1000});
  assert.equal(environment._emscripten_webgl_create_context(96, 8), 42);
  assert.equal(environment._emscripten_set_canvas_element_size(96, surface.width, surface.height), 0);
  assert.equal(environment.findEventTarget(1), adapter.document);
  assert.equal(environment.findEventTarget(2), adapter.window);
  for (const key of ["canvas", "#", "#canvas", "#" + surface.id]) {
    assert.equal(environment.findCanvasEventTarget(key), surface);
  }
  assert.equal(environment.findEventTarget("body"), adapter.document.body);
  assert.equal(environment.findEventTarget("unknown"), null);
  assert.equal(environment.document, hostDocument);
  const missing = {document: hostDocument};
  script.runInNewContext(missing, {timeout: 1000});
  assert.equal(missing.findEventTarget("canvas"), null);
  const browser = {document: {querySelector(key) {
    assert.equal(this, browser.document);
    return key === "#canvas" ? surface : null;
  }}};
  script.runInNewContext(browser, {timeout: 1000});
  assert.equal(browser.findCanvasEventTarget("#canvas"), surface);
  console.log("PASS exported Emscripten WebGL target, read-only host document and browser fallback");
}

module.exports = checkTargets;
if (require.main === module) {
  const gl = {};
  const input = process.argv[2];
  const directory = fs.statSync(input).isDirectory();
  if (directory) {
    for (const name of ["game.js", "game.json", "project.config.json"]) {
      assert(fs.existsSync(path.join(input, name)), "微信小游戏根目录缺少 " + name + "，请重新导入 bin/dist 下对应的小游戏目录");
    }
    const config = name => JSON.parse(fs.readFileSync(path.join(input, name), "utf8").replace(/^\uFEFF/, ""));
    const shared = config("project.config.json");
    const local = fs.existsSync(path.join(input, "project.private.config.json")) ? config("project.private.config.json") : {};
    assert.equal(local.compileType ?? shared.compileType, "game", "请在微信开发者工具选择「小游戏 → 导入」，使用小游戏 AppID 或测试号。普通小程序会查找 app.json");
    console.log("PASS 微信小游戏根目录 (compileType=game)", path.resolve(input));
  }
  const file = directory ? path.join(input, "js/libs/godot.js") : input;
  checkTargets(file, {
    canvas: {id: "surface", width: 960, height: 540, getContext: () => gl},
    document: {body: {}, querySelector(key) {return key === "body" ? this.body : null;}},
    window: {}
  });
}
