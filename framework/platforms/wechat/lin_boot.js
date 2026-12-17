// Start Lin before the plugin calls Engine.start. The app bundle contains both WASM files.
(function (scope) {
  "use strict";
  const decoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8") : null;
  function utf8(bytes) {
    if (decoder) return decoder.decode(bytes);
    let encoded = "";
    for (let i = 0; i < bytes.length; i++) encoded += "%" + ("0" + bytes[i].toString(16)).slice(-2);
    return decodeURIComponent(encoded);
  }
  scope.startLinGame = async function (api, gameGlobal, testing = false) {
    if (!api || typeof api.instantiate !== "function") throw Error("WXWebAssembly unavailable");
    const host = await scope.createLinHost(imports => api.instantiate("lin.wasm", imports), utf8);
    // The build checks this file against the signed package before export.
    host.build = "@DIGEST@";
    host.test = testing;
    const adapter = gameGlobal.__adapter || {};
    const targets = [gameGlobal, scope, gameGlobal.window, adapter.window];
    for (const target of targets) if (target) target.LinGame = host;
    return host;
  };
})(globalThis);
