// Local signing adapter for the Lin workspace. Never ship this directory or the private key.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import {selection} from "./selection.mjs";
import {validateConfig} from "../shared/tables.mjs";

const [action, root, folder, keys, selected] = process.argv.slice(2);
assert(["baseline", "verify", "release"].includes(action));
const read = p => fs.readFileSync(p);
const json = p => JSON.parse(read(p));
const identity = json(path.join(root, "identity.json"));
const raw = read(path.join(folder, "manifest.json"));
const manifest = JSON.parse(raw);
for (const field of Object.keys(identity)) assert.equal(manifest[field], identity[field], "Fixed identity changed: " + field);
const developer = identity.channel==="local";
const priv = developer ? path.join(keys, "dev_signing_key.pem") : process.env.LIN_SIGNING_KEY;
if (!developer && action!=="verify") {
    assert(priv && path.isAbsolute(priv) && fs.existsSync(priv), "Set LIN_SIGNING_KEY to a provisioned signing key for this channel");
    const resolved=fs.realpathSync(priv);
    assert(!resolved.toLowerCase().startsWith((fs.realpathSync(".")+path.sep).toLowerCase()),"Release signing keys must live outside this workspace");
}
const pub = path.join(root, "public.txt");
const sig = path.join(folder, "manifest.sig");
function verify(key, data, proof) {
    assert.equal(key.asymmetricKeyType, "rsa");
    assert.equal(key.asymmetricKeyDetails.modulusLength, 2048);
    assert(crypto.verify("sha256", data, key, proof), "Signature verification failed");
}
function store(target, data) {
    const tmp = target + "." + crypto.randomUUID();
    try {
        fs.writeFileSync(tmp, data, {flag: "wx", mode: 0o600});
        assert(read(tmp).equals(Buffer.from(data)));
        fs.renameSync(tmp, target);
    } finally { fs.rmSync(tmp, {force: true}); }
}
if (action === "verify") {
    verify(crypto.createPublicKey(read(pub)), raw, read(sig));
} else {
    for (const [id, entry] of Object.entries(manifest.assets)) {
        assert(id.split("/").every(part => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part)), "Invalid asset ID " + id);
        assert.equal(entry.file.split(".")[0], id);
        if (entry.file.endsWith(".json")) {
            const data = json(path.join(folder, "resources", entry.file));
            if (id.startsWith("config/")) {
                try { validateConfig(data); } catch (e) { throw Error(entry.file + " " + e.message); }
            }
            assert(data && typeof data === "object" && !Array.isArray(data), "Expected a JSON object: " + entry.file);
        }
    }
    if (!fs.existsSync(priv)) {
        assert(developer && action === "baseline" && !fs.existsSync(pub), "Restore the original private key first");
        const key = crypto.generateKeyPairSync("rsa", {modulusLength: 2048}).privateKey;
        fs.writeFileSync(priv, key.export({type: "pkcs8", format: "pem"}), {flag:"wx", mode:0o600});
    }
    const key = crypto.createPrivateKey(read(priv));
    const publicKey = crypto.createPublicKey(key);
    const exportPem = k => k.export({format:"pem",type:"spki"});
    if (fs.existsSync(pub)) assert(exportPem(crypto.createPublicKey(read(pub))) === exportPem(publicKey), "Signing key mismatch. Restore the key that signed this baseline.");
    else assert.equal(action, "baseline");
    const sign = data => {
        const proof = crypto.sign("sha256", data, key);
        verify(publicKey, data, proof);
        return proof;
    };
    const signature = sign(raw);
    if (action === "baseline") store(pub, exportPem(publicKey));
    store(sig, signature);
    if (action === "release") {
        const current = path.join(root, "feed/current.json");
        const previous = fs.existsSync(current) ? json(current).issued : 0;
        const version = Number(selected);
        assert(Number.isSafeInteger(previous) && previous>=0);
        assert(Number.isInteger(version) && Object.hasOwn(manifest.profiles, String(version)));
        const pointer = selection(identity,raw,version,previous,sign);
        store(path.join(path.dirname(folder), "current.json"),JSON.stringify(pointer));
    }
}
console.log("CRYPTO_OK");
