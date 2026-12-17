// Execute the actual Lin code with a local implementation of the loader contract.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const crypto = require("node:crypto");
const root = process.argv[2];
const file = name => fs.readFileSync(path.join(root, name));
const bytes = file("lin.wasm");
const digest = crypto.createHash("sha256").update(bytes).digest("hex");
const moduleBytes = new WebAssembly.Module(bytes);
for (const item of WebAssembly.Module.imports(moduleBytes)) {
  assert.equal(item.module,"env");
  assert.match(item.name,/^gd_(receive|frame|lookup|label|move|flag|scene|call|protocol)$/);
}
const steps = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3],"utf8")) : [];
async function check(legacy) {
  const adapter = {window: {}};
  const globals = {__adapter: adapter};
  const context = vm.createContext(legacy ? {} : {TextDecoder});
  for (const name of ["lin_host.js", "lin_boot.js"]) {
    vm.runInContext(file(name).toString(), context, {filename:name});
  }
  let calls = 0;
  const api = {
    async instantiate(name,imports) {
      assert.equal(name,"lin.wasm");
      calls++;
      const instance = await WebAssembly.instantiate(moduleBytes, imports);
      return legacy ? instance : {instance};
    }
  };
  await assert.rejects(context.startLinGame(null,globals),/WXWebAssembly/);
  const game=await context.startLinGame(api,globals);
  assert.equal(game.build,digest);
  assert.equal(legacy?globals.LinGame:adapter.window.LinGame,game);
  assert.equal(calls,1);
  assert.equal(game.test,false);
  const run=(...op)=>JSON.parse(game.dispatch(...op));
  require("./wechat_scene")(game);
  const init=run(0);
  assert(init.value>=0);
  assert.equal(run(-2,1).value,-3);
  assert.equal(run(-3).value,0);
  assert.equal(run(-4,2147483647).value,-3);
  for (const step of steps) {
    const result=run(...step.command);
    assert(result.value>=0,JSON.stringify(step));
    if (step.value!==undefined) assert.equal(result.value,step.value);
    const view=JSON.parse(game.snapshot(step.kind || 0));
    for (const [index,expected] of Object.entries(step.view || {})) {
      assert.equal(view[Number(index)],expected,JSON.stringify(step));
    }
    if (step.flags) assert.equal(result.batch.filter(x=>x[0]==="flag").length,step.flags);
  }
}
(async()=>{
  await check(false);
  await check(true);
  console.log("PASS local WXWebAssembly contract; "+steps.length+" game steps x 2 loaders; no WeChat device");
})().catch(error=>{console.error(error); process.exitCode=1;});
