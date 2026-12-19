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
  const id = process.argv[3];
  if (id && !fs.existsSync(input)) {
    console.error("没有可导入的工程，请先执行 just preview " + id + " -p wechat");
    process.exit(1);
  }
  const directory = fs.statSync(input).isDirectory();
  if (directory) {
    for (const name of ["game.js", "game.json", "project.config.json"]) {
      assert(fs.existsSync(path.join(input, name)), "微信小游戏根目录缺少 " + name + "，请重新导入 bin/dist 下对应的小游戏目录");
    }
    const config = name => JSON.parse(fs.readFileSync(path.join(input, name), "utf8").replace(/^\uFEFF/, ""));
    const shared = config("project.config.json");
    const local = fs.existsSync(path.join(input, "project.private.config.json")) ? config("project.private.config.json") : {};
    assert.equal(local.compileType ?? shared.compileType, "game", "请在微信开发者工具选择「小游戏 → 导入」，使用小游戏 AppID 或测试号。普通小程序会查找 app.json");
    const entry = fs.readFileSync(path.join(input,"game.js"),"utf8");
    if (entry.includes("WeChat startup failed") || entry.includes("loader.load()")) {
      console.error("检测到旧版 [Loader] 入口，可能触发 document.querySelector 异常。请重新导出并导入 bin/dist 下的小游戏工程。");
      process.exit(1);
    }
    console.log("PASS 微信小游戏根目录 (compileType=game)", path.resolve(input));
    if (id) {
      assert(/^[a-z][a-z0-9_]{0,47}$/.test(id));
      const name = id + "_wechat_wasm32";
      const state = config("../.state/"+name+".json");
      assert.equal(state.game,id);
      const hash = file => require("node:crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex");
      for (const [key,digest] of Object.entries(state.files)) {
        assert(!key.includes("..") && !path.isAbsolute(key));
        assert.equal(hash(path.join(input,key)),digest,"导入目录有本地改动，请核对 " + key);
      }
      assert.equal(state.files["lin_host.js"],hash("framework/platforms/web/lin_host.js"),"WASM 宿主已更新，请重新导出");
      assert.equal(state.files["adapter.js"],hash("plugins/godot-lin-for-mini-game/runtime/adapter.js"),"微信适配器已更新，请重新导出");
      console.log("当前工程",local.projectname || shared.projectname || name,"Lin WASM",state.files["lin.wasm"].slice(0,12));
      const project = ["examples","games"].map(root=>path.join(root,id,"game.json")).find(file=>fs.existsSync(file));
      if (project && JSON.parse(fs.readFileSync(project,"utf8")).display?.orientation === "auto") {
        assert.equal(config("game.json").deviceOrientation,"portrait","自动布局要求微信竖屏容器，请重新导出。");
        console.log("自动横竖屏 · 竖握按高度排版，机顶朝左横握时菜单在左。没有重力读数时沿用窗口方向。");
      }
      const dev = path.join("bin/games",id,"device/wechat_wasm32/identity.json");
      if (fs.existsSync(dev) && JSON.parse(fs.readFileSync(dev)).build === state.files["lin.wasm"])
        console.log("当前为真机验收包，可在 QA 栏检查读档和恢复次数。");
      const appid = local.appid || shared.appid;
      if (!appid || appid === "touristappid") {
        console.warn("尚未配置小游戏 AppID，请在开发者工具选择测试号或有权限的小游戏。");
      } else {
        console.log("已配置 AppID，本地校验不查询微信权限。若提示登录用户不是开发者，请在「微信开发者工具 → 切换账号」登录有该项目开发权限的微信号。");
        console.log("手机验收请点「预览」，用同一微信号扫新码。其他账号的体验权限由项目管理员在微信公众平台管理。");
      }
      console.log("在开发者工具核对项目目录，重新编译后应出现 LIN_GAME_READY 和 LIN_GAME_DRAWN。");
    }
  }
  const file = directory ? path.join(input, "js/libs/godot.js") : input;
  checkTargets(file, {
    canvas: {id: "surface", width: 960, height: 540, getContext: () => gl},
    document: {body: {}, querySelector(key) {return key === "body" ? this.body : null;}},
    window: {}
  });
}
