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
  assert.match(item.name,/^gd_(frame|log|test|build|top|pop|type|put|get|typed|callv|keep|drop|signal|command|mobile|screen|storage|audio|request|files)$/);
}
assert(WebAssembly.Module.imports(moduleBytes).some(item=>item.name==="gd_typed"),"missing typed scene protocol");
const exportsList = WebAssembly.Module.exports(moduleBytes).map(x=>x.name);
for (const name of ["lin_notify","lin_command","lin_frame","memory"]) assert(exportsList.includes(name),name);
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
  assert.equal(game.dispatch(0),-1,"Commands before the engine is attached must fail");
  assert.equal(game.dispatch(-2,1),-1);
  assert.equal(game.snapshot(0),"[]");
  assert.throws(()=>game.attach({}),/Variant ABI/);
}
(async()=>{
  await check(false);
  await check(true);
  console.log("PASS WXWebAssembly handoff with both loader shapes. Gameplay runs in the WebGL test.");
})().catch(error=>{console.error(error); process.exitCode=1;});
