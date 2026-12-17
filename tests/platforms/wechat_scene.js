// Node 加载器没有 Godot 实例，只模拟示例的场景协议。真实场景由 binding-scenes 和 Chrome 验证。
"use strict";
const assert = require("node:assert/strict");
const {methods,revision} = require("../../plugins/godot-lin-binding/src/schema.json");
const routes = JSON.stringify(methods);
module.exports = function installScene(game) {
  let next = 1;
  const slots = new Map([[1,{children:[]}]]);
  const paths = new Map();
  const assign = () => {
    slots.set(++next,{children:[]});
    return next;
  };
  function call(op,id,[kind,a,b]) {
    const slot = slots.get(id);
    if (op === -9) {
      assert(slot);
      if (a === ".") return id;
      const key = id + ":" + a;
      if (!paths.has(key)) paths.set(key,assign());
      return paths.get(key);
    }
    if (op === -6) return assign();
    assert(slot, "Stale test slot " + id);
    switch (op) {
      case -1: return 1;
      case -2: return assign();
      case -3: assert(slots.has(a)); slot.children.push(a); return 1;
      case -4: assert(slot.children.includes(a)); slot.children.splice(slot.children.indexOf(a),1); return 1;
      case -5: case -7: return Number(slots.delete(id));
      case -8:
        if (b === 2) return Number(slot.signal === a);
        slot.signal = b === 1 ? a : undefined;
        return 1;
    }
    const [,method] = methods[op];
    switch (method) {
      case "get_child_count": return slot.children.length;
      case "get_child": return slot.children[kind] || 0;
      case "instantiate": return assign();
      default: throw Error("Unsupported test call: " + method);
    }
  }
  game.install((token,json)=>{
    const [op,id,args,batch] = JSON.parse(json);
    for (const cmd of batch) assert(slots.has(cmd[1]));
    assert(game.reply(token,JSON.stringify([1,call(op,id,args)])));
  },routes,revision);
};
