#!/usr/bin/env node
// Installs a DSH release from npm and packs it as a read-only tree for WebPod's host processes
// (host-exec's tree format: per entry u32 path length, path, u32 mode, u32 size, data), cut into chunks of
// whole entries so that pod.hostExec.addTree can fetch them in parallel.
//
//   node scripts/pack-dsh.mjs [--version 0.2.1-rc.1] [--prefix /opt/dsh] [--chunk 8] [--keep-heavy]
//
// Writes public/dsh/tree.json ({ version, prefix, files, size, chunks: [{ url, size, gzipSize }] }) and the chunks.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const { values: opt } = parseArgs({
  options: {
    version: { type: "string", default: "0.2.1-rc.1" },
    prefix: { type: "string", default: "/opt/dsh" },
    chunk: { type: "string", default: "8" },
    "keep-heavy": { type: "boolean", default: false },
  },
});
const install = join(here, ".dsh", opt.version);
if (!existsSync(join(install, "node_modules", "@deepseek-ai", "dsh"))) {
  mkdirSync(install, { recursive: true });
  writeFileSync(join(install, "package.json"), JSON.stringify({ name: "dsh-install", private: true, type: "module", dependencies: { "@deepseek-ai/dsh": opt.version } }, null, 2));
  execFileSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: install, stdio: "inherit" });
  execFileSync("npm", ["dedupe", "--no-audit", "--no-fund"], { cwd: install, stdio: "inherit" });
}

// Left out: what host processes cannot load or a first boot does not need.
const SKIP = [/\.map$/, /\.d\.[cm]?ts$/, /(^|\/)(README|CHANGELOG|HISTORY)[^/]*$/i, /^node_modules\/\.package-lock\.json$/];
const HEAVY = [
  /^node_modules\/@deepseek-ai\/libreoffice-kit-wasm\//, // office preview, 146 MB of wasm
  /^node_modules\/sherpa-onnx[^/]*\//, // local speech recognition, native
  /^node_modules\/@img\/sharp-libvips[^/]*\//, // sharp's native libvips (host-exec has its own sharp)
  // native addons (but the ones the PoC's host-exec stands in for)
  /^(?!node_modules\/node-addon-require-builtin-linux-x64-musl\/|node_modules\/@deepseek-ai\/node-addon-system-linux-x64\/bin\/musl\/).*\.node$/,
];
const skip = (rel) => SKIP.some((re) => re.test(rel)) || (!opt["keep-heavy"] && HEAVY.some((re) => re.test(rel)));

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name), rel = relative(install, abs), st = lstatSync(abs);
    if (skip(rel) || skip(rel + "/")) continue;
    if (st.isDirectory()) walk(abs);
    else if (st.isSymbolicLink()) files.push([rel, Buffer.from(readlinkSync(abs)), 0o120777]);
    else if (st.isFile()) files.push([rel, readFileSync(abs), st.mode & 0o111 ? 0o100755 : 0o100644]);
  }
};
files.push(["package.json", readFileSync(join(install, "package.json")), 0o100644]);
walk(join(install, "node_modules"));
// The probes (probe/*.mjs) under <prefix>-poc/.
const probes = [];
for (const name of readdirSync(join(here, "probe")).sort()) probes.push(["../" + opt.prefix.split("/").pop() + "-poc/" + name, readFileSync(join(here, "probe", name)), 0o100644]);

const prefix = opt.prefix.replace(/\/$/, "");
const chunkSize = Number(opt.chunk) * 1024 * 1024;
const chunks = [[]];
let cur = 0, size = 0;
for (const [rel, data, mode] of [...probes, ...files.sort((a, b) => (a[0] < b[0] ? -1 : 1))]) {
  const p = Buffer.from(rel.startsWith("../") ? prefix.slice(0, prefix.lastIndexOf("/")) + "/" + rel.slice(3) : prefix + "/" + rel);
  const head = Buffer.alloc(12 + p.length);
  head.writeUInt32LE(p.length, 0);
  p.copy(head, 4);
  head.writeUInt32LE(mode, 4 + p.length);
  head.writeUInt32LE(data.length, 8 + p.length);
  if (cur >= chunkSize) { chunks.push([]); cur = 0; }
  chunks.at(-1).push(head, data);
  cur += head.length + data.length;
  size += head.length + data.length;
}
const out = join(here, "public", "dsh");
// (the files, not the directory: vite's dev server keeps watching it)
mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) rmSync(join(out, name), { force: true });
const manifest = { version: opt.version, prefix, roots: [prefix, prefix + "-poc"], files: files.length, size, chunks: [] };
chunks.forEach((parts, i) => {
  const data = Buffer.concat(parts), url = "tree-" + i + "." + createHash("sha256").update(data).digest("hex").slice(0, 16) + ".bin";
  writeFileSync(join(out, url), data);
  manifest.chunks.push({ url, size: data.length, gzipSize: gzipSync(data, { level: 6 }).length });
});
writeFileSync(join(out, "tree.json"), JSON.stringify(manifest, null, 2) + "\n");
const gz = manifest.chunks.reduce((n, c) => n + c.gzipSize, 0);
console.log(`dsh ${opt.version}: ${files.length} files, ${(size / 1048576).toFixed(1)} MiB in ${chunks.length} chunks (${(gz / 1048576).toFixed(1)} MiB gzipped)`);
