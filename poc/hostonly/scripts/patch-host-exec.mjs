#!/usr/bin/env node
// PoC only: a stand-in for node-addon-require-builtin's native binding in the installed @webpodjs/host-exec 0.6.1,
// forwarding to node's internal require, as the WebPod change for it will. It lets the PoC measure DSH's start before
// that change is released; nothing of WebDSH depends on it. Idempotent.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const file = join(dirname(require.resolve("@webpodjs/host-exec/package.json")), "dist", "host-node.js");
let src = readFileSync(file, "utf8");
const MARK = "/* poc: require-builtin */";
if (src.includes(MARK)) process.exit(0);
const table = '  [/\\/(?:@[^/]+\\/)?node-pty(?:-prebuilt-multiarch)?';
const loader = '    if (sub.loader === "node-pty") {';
if (!src.includes(table) || !src.includes(loader)) throw new Error("host-node.js: not the expected 0.6.1 build");
src = src.replace(table, '  ' + MARK + ' [/\\/node-addon-require-builtin(?:-[^/]+\\/prebuilt\\/[^/]+|\\/build\\/[^/]+\\/[^/]+\\/require_builtin)\\.node$/, null, null, "require-builtin"],\n' + table);
src = src.replace(loader, '    if (sub.loader === "require-builtin") { module.exports = { requireBuiltin: (id) => ctx.requireBuiltin(id), isAllowedInternalId: () => true, getNativeBindingInfo: () => ({ mode: "unrestricted", product: "require-builtin", backend: "napi", abi: "napi-v9" }) }; return; }\n' + loader);
writeFileSync(file, src);
console.error("host-exec: require-builtin stand-in added to " + file);
