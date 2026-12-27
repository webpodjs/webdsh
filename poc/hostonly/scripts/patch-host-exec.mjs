#!/usr/bin/env node
// PoC only: stand-ins for two of DSH's native addons in the installed @webpodjs/host-exec 0.6.1, until WebPod has its
// own; nothing of WebDSH depends on them. Idempotent.
// - node-addon-require-builtin: requireBuiltin forwarding to node's internal require.
// - @deepseek-ai/node-addon-system's flock (tryLock(fd, cb)): always granted. Enough for one DSH process; WebPod's
//   needs a lock table shared by host processes (and the guest).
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
src = src.replace(table, '  ' + MARK + ' [/\\/node-addon-require-builtin(?:-[^/]+\\/prebuilt\\/[^/]+|\\/build\\/[^/]+\\/[^/]+\\/require_builtin)\\.node$/, null, null, "require-builtin"],\n' +
    '  [/\\/@deepseek-ai\\/node-addon-system-linux-[^/]+\\/bin\\/(?:glibc|musl)\\/system\\.node$/, null, null, "dsh-system"],\n' + table);
src = src.replace(loader, '    if (sub.loader === "require-builtin") { module.exports = { requireBuiltin: (id) => ctx.requireBuiltin(id), isAllowedInternalId: () => true, getNativeBindingInfo: () => ({ mode: "unrestricted", product: "require-builtin", backend: "napi", abi: "napi-v9" }) }; return; }\n' +
  '    if (sub.loader === "dsh-system") { module.exports = { tryLock: (fd, cb) => queueMicrotask(() => cb(0)) }; return; }\n' + loader);
writeFileSync(file, src);
console.error("host-exec: stand-ins added to " + file);
