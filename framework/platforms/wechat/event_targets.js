// Emscripten 6 normally queries globalThis.document. In WeChat the host can
// supply a read-only non-DOM document. Use the same canvas as the loader,
// including its input/getContext proxy, without changing the host globals.
var godotEventAdapter = typeof GameGlobal !== "undefined" && GameGlobal.__adapter;
var godotEventDocument = (godotEventAdapter && godotEventAdapter.document) || globalThis.document;
var specialHTMLTargets = [0, godotEventDocument || 0, (godotEventAdapter && godotEventAdapter.window) || globalThis.window || 0];
var findEventTarget = target => {
    target = maybeCStringToJsString(target);
    if (target === 1 || target === 2) return specialHTMLTargets[target];
    if (!target || typeof target !== "string") return null;
    var surface = godotEventAdapter && godotEventAdapter.canvas;
    if (surface && (target === "canvas" || target === "#canvas" || target === "#" ||
        (surface.id && target === "#" + surface.id))) return surface;
    if (godotEventDocument && typeof godotEventDocument.querySelector === "function") {
        return godotEventDocument.querySelector(target);
    }
    return null;
};
