#!/usr/bin/env node
// Packs DeepSeek Harness (the release dsh.json names) for WebPod's host processes: a read-only tree (host-exec's
// format, as WebCode's server/pack.mjs writes it) that host processes see at the prefix, with the Host launcher
// (host/) beside its node_modules (docs/architecture.md, "The Host tree").
//
//   node pack/pack.mjs [--out dist/dsh-pack] [--stage .dsh-stage] [--chunk 4] [--reinstall] [--no-build]
//
// The Host's start set (pack/start-set.txt, pack/start-set.mjs records it: the files the Host opens until it listens)
// and WebDSH's own packages come first, in chunks of their own (dsh-tree.json's start: the first start.chunks chunks),
// the rest after them, by path.
//
// --no-build: packages/* as they are (by default each with a build script is built first, after npm ci where its
// node_modules was not installed from its package-lock.json as it is). --reinstall: the release and the packages'
// node_modules installed again.
//
// Writes <out>/dsh-tree.json ({ version, prefix, files, size, sha256, chunks, index, start }), the chunks
// (dsh-tree.<sha256 prefix>.gz: whole entries each, gzipped; chunks[i] = { url, size, sha256, encoding, offset,
// rawSize, rawSha256 }) and the tree's index (dsh-tree-index.<sha256 prefix>.json.gz, gzipped as the chunks are: [path
// below the prefix, mode, offset of its data in the tree, size, and a link's target] per entry, in the tree's order).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url)), root = dirname(here);
const dsh = JSON.parse(readFileSync(join(root, "dsh.json"), "utf8"));
const { values: opt } = parseArgs({
  options: {
    out: { type: "string", default: join(root, "dist", "dsh-pack") },
    stage: { type: "string", default: join(root, ".dsh-stage") },
    chunk: { type: "string", default: "4" },
    reinstall: { type: "boolean", default: false },
    "no-build": { type: "boolean", default: false },
  },
});
const prefix = dsh.prefix.replace(/\/$/, "");

// The release, installed as npm installs it (no lifecycle scripts: they would build or download native code for this
// machine), once per version.
const stage = opt.stage;
const stamp = join(stage, ".webdsh-stage.json");
const wanted = JSON.stringify({ version: dsh.version, packages: dsh.packages });
if (opt.reinstall || !existsSync(stamp) || readFileSync(stamp, "utf8") !== wanted) {
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  writeFileSync(join(stage, "package.json"), JSON.stringify({ name: "webdsh-host-tree", private: true, type: "module", dependencies: Object.fromEntries(dsh.packages.map((p) => [p, dsh.version])) }, null, 2) + "\n");
  console.log("pack.mjs: npm install " + dsh.packages.map((p) => p + "@" + dsh.version).join(" "));
  execFileSync("npm", ["install", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", "--os=linux", "--cpu=x64", "--libc=musl"], { cwd: stage, stdio: "inherit" });
  writeFileSync(stamp, wanted);
}

// Left out: native code (host processes are WebPod's Node, which loads no .node file: the addons it has bindings or
// stand-ins for are found by their paths, PLACEHOLDERS), what only native code loads, and what the browser page or
// no web deployment uses.
const SKIP = [
  /^\.webdsh-stage\.json$/, /^package-lock\.json$/, /(^|\/)node_modules\/\.bin\//, /(^|\/)node_modules\/\.package-lock\.json$/,
  /\.node$/, /\.map$/, /\.d\.[cm]?ts$/, /(^|\/)(test|tests|__tests__|docs|\.github)\//,
  // Prebuilt native programs and libraries.
  /(^|\/)node_modules\/node-pty\/(build|prebuilds|deps|third_party)\//, /(^|\/)node_modules\/@img\//, /(^|\/)node_modules\/@koromix\/koffi-[^/]+\//,
  // (not node-addon-system's landlock-run: WebPod's host exec runs DSH's sandboxed commands under its own rules when a
  // host process starts that launcher, which it knows by its path and its ELF header)
  /(^|\/)node_modules\/sherpa-onnx[^/]*\//,
  /(^|\/)node_modules\/@vscode\/ripgrep-[^/]+\//,
  // koffi's JS, without its native FFI library (which the tree has not).
  /(^|\/)node_modules\/koffi\//,
  // Plugins a web deployment does not load: product analytics (the desktop's), tmux's context (no tmux in a pod).
  /(^|\/)node_modules\/@deepseek-ai\/dsh-(client-product-analytics|tmux-context)\//,
  // LibreOffice (the desktop's document conversion; in WebAssembly up to DSH 0.2, native builds per platform since 0.4):
  // not in a web page's tab.
  /(^|\/)node_modules\/@deepseek-ai\/libreoffice-kit-[^/]+\//,
  // LibreOffice Kit's JS too: without its native build it only says LibreOffice is not there, as office-kit does when
  // the Kit is missing.
  /(^|\/)node_modules\/@deepseek-ai\/libreoffice-kit\//,
  // Computer use on Windows (its rows load on win32 only, and the webdsh bundle turns computer use off).
  /(^|\/)node_modules\/@deepseek-ai\/dsh-cua-windows\//,
  // The account settings and sign-in screens: the webdsh bundle turns their row off (API keys only).
  /(^|\/)node_modules\/@deepseek-ai\/dsh-client-ui-settings-account\//,
  // Experimental optional bundles WebDSH does not offer, which the plugin manager would: Live Share and the forges
  // (GitHub, GitLab). They are left out of DeepSeek Harness's dependencies as well (DSH_MANIFEST).
  /(^|\/)node_modules\/@deepseek-ai\/dsh-experimental-liveshare(-protocol)?\//,
  /(^|\/)node_modules\/@deepseek-ai\/(dsh-experimental-(client-ui-)?forge(-bundle|-github|-session)?|dsh-forge-gitlab)\//,
  // Chrome DevTools' front end, for the inspector profile's.
  /(^|\/)node_modules\/@deepseek-ai\/dsh-experimental-inspector\/lib\/devtools\//,
  // TypeScript sources a package ships beside its build.
  /(^|\/)node_modules\/zod\/src\//,
  // The page serves the web frontend itself (web/): the Host reads its index.html only.
  /^node_modules\/@deepseek-ai\/dsh-web-frontend\/(?!(?:package\.json|dist|dist\/index\.html)\/?$)./,
];
// Files host processes are to find, without their native code (an empty file at each): addons WebPod's host exec
// has a binding for, which its loader looks for by path before it loads them.
const PLACEHOLDERS = [
  "node_modules/node-addon-require-builtin-linux-x64-musl/prebuilt/linux-x64-musl-napi-v9.node",
  // (its flock: host processes are musl's, as process.report says)
  "node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/musl/system.node",
  // node-pty's (DSH's terminals, dsh-subprocess-local): a terminal of the pod's. Its loader looks for a release's
  // prebuilds/<platform>-<arch>/pty.node, which WebPod's host exec takes as its binding.
  "node_modules/node-pty/prebuilds/linux-x64/pty.node",
];
// The Host launcher, beside node_modules (host/: its files at the tree's root).
const HOST = join(root, "host");

const files = [];
const walk = (base, dir, into = "") => {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name), rel = (into ? into + "/" : "") + relative(base, abs).split("\\").join("/"), st = lstatSync(abs);
    if (SKIP.some((re) => re.test(rel) || re.test(rel + "/"))) continue;
    if (st.isDirectory() && into && dir === base && (name === "node_modules" || name === "src")) continue;
    if (st.isDirectory()) walk(base, abs, into);
    else if (st.isSymbolicLink()) files.push([rel, Buffer.from(readlinkSync(abs)), 0o120777]);
    else if (st.isFile()) files.push([rel, readFileSync(abs), st.mode & 0o111 ? 0o100755 : 0o100644]);
  }
};
walk(stage, stage);
const byPath = new Map(files.map((f) => [f[0], f]));
for (const name of readdirSync(HOST)) {
  const abs = join(HOST, name);
  if (!lstatSync(abs).isFile()) continue;
  byPath.set(name, [name, readFileSync(abs), 0o100644]);
}
for (const p of PLACEHOLDERS) byPath.set(p, [p, Buffer.alloc(0), 0o100644]);
// DeepSeek Harness's own manifest without the dependencies left out: its plugin manager offers each optional bundle the
// installation depends on, and would list one left out by its bare name, with nothing to switch on.
const DSH_MANIFEST = "node_modules/@deepseek-ai/dsh/package.json";
const dshManifest = JSON.parse(byPath.get(DSH_MANIFEST)[1].toString("utf8"));
const leftOut = [];
for (const field of ["dependencies", "optionalDependencies"]) {
  for (const name of Object.keys(dshManifest[field] ?? {})) {
    if (byPath.has("node_modules/" + name + "/package.json")) continue;
    delete dshManifest[field][name];
    leftOut.push(name);
  }
}
if (leftOut.length) {
  byPath.set(DSH_MANIFEST, [DSH_MANIFEST, Buffer.from(JSON.stringify(dshManifest, null, 2) + "\n"), 0o100644]);
  console.log("pack.mjs: left out of DeepSeek Harness's dependencies: " + leftOut.join(", "));
}
// WebDSH's own DSH plugins (packages/*, built): each in node_modules under its name, with the files its package.json
// lists (all but node_modules/ and src/ when it lists none). A plugin is a dependency of the profile that loads it.
const PACKAGES = join(root, "packages");
for (const dir of existsSync(PACKAGES) ? readdirSync(PACKAGES).sort() : []) {
  const pkgDir = join(PACKAGES, dir);
  if (!existsSync(join(pkgDir, "package.json"))) continue;
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  if (!opt["no-build"] && pkg.scripts?.build) {
    // (again when its lock, or its package.json without one, is not the one node_modules was installed from)
    const lock = existsSync(join(pkgDir, "package-lock.json")) ? "package-lock.json" : "package.json";
    const installed = join(pkgDir, "node_modules", ".webdsh-installed");
    const hash = createHash("sha256").update(readFileSync(join(pkgDir, lock))).digest("hex");
    if (opt.reinstall || !existsSync(installed) || readFileSync(installed, "utf8") !== hash) {
      rmSync(join(pkgDir, "node_modules"), { recursive: true, force: true });
      execFileSync("npm", [lock === "package-lock.json" ? "ci" : "install", "--no-audit", "--no-fund"], { cwd: pkgDir, stdio: "inherit" });
      writeFileSync(installed, hash);
    }
    console.log("pack.mjs: building " + pkg.name);
    execFileSync("npm", ["run", "build"], { cwd: pkgDir, stdio: "inherit" });
  }
  const listed = pkg.files ? ["package.json", ...pkg.files] : undefined;
  const into = "node_modules/" + pkg.name;
  const before = files.length;
  walk(pkgDir, pkgDir, into);
  for (const f of files.splice(before)) {
    const rel = f[0].slice(into.length + 1);
    if (/^(node_modules|src)\//.test(rel)) continue;
    if (listed && !listed.some((p) => rel === p || rel.startsWith(p.replace(/\/?\*\*?.*$/, "").replace(/\/$/, "") + "/") || new RegExp("^" + p.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*") + "$").test(rel))) continue;
    byPath.set(f[0], f);
  }
}

// npm nests a copy of a package under each dependent that wants another version than the hoisted one: hundreds of
// copies of one zod. A copy whose files are the same as an earlier one's becomes a link to that one (host processes
// resolve links to their targets, so the copies are one module instance as well).
const packageDirs = new Map();
for (const rel of byPath.keys()) {
  const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/@][^/]*)\/package\.json$/.exec(rel);
  if (m && m[1].includes("/node_modules/")) packageDirs.set(m[1], []);
}
for (const [rel, data, mode] of byPath.values()) {
  for (let d = rel.lastIndexOf("/"); d > 0; d = rel.lastIndexOf("/", d - 1)) {
    const files = packageDirs.get(rel.slice(0, d));
    if (files) { files.push(rel.slice(d + 1) + "\0" + mode + "\0" + createHash("sha256").update(data).digest("hex")); break; }
  }
}
const canonical = new Map();
let linked = 0;
for (const [dir, list] of [...packageDirs].sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))) {
  const name = dir.slice(dir.lastIndexOf("node_modules/") + 13);
  const key = name + "\0" + createHash("sha256").update(list.sort().join("\n")).digest("hex");
  const first = canonical.get(key);
  if (first === undefined) { canonical.set(key, dir); continue; }
  for (const rel of [...byPath.keys()]) if (rel.startsWith(dir + "/")) byPath.delete(rel);
  const target = relative(dirname(dir), first).split("\\").join("/");
  byPath.set(dir, [dir, Buffer.from(target), 0o120777]);
  linked++;
}
if (linked) console.log("pack.mjs: " + linked + " nested copies of packages linked to an identical one");
if (!byPath.has("node_modules/@deepseek-ai/dsh/package.json")) throw new Error("pack.mjs: no @deepseek-ai/dsh in " + stage);

// The start set: the files of start-set.txt, as the tree has them (through its links: a nested copy linked to an
// identical one is that one), and WebDSH's own packages.
const START_SET = join(here, "start-set.txt");
const startOrder = [];
{
  const isLink = (p) => byPath.get(p)?.[2] === 0o120777;
  const resolve = (p) => {
    let cur = "";
    for (const part of p.split("/")) {
      cur = cur ? cur + "/" + part : part;
      for (let hops = 0; isLink(cur) && hops < 40; hops++) cur = posix.normalize(posix.join(posix.dirname(cur), byPath.get(cur)[1].toString()));
    }
    return cur;
  };
  const listed = existsSync(START_SET) ? readFileSync(START_SET, "utf8").split("\n").filter(Boolean) : [];
  const own = [...byPath.keys()].filter((p) => p.startsWith("node_modules/@webdsh/")).sort();
  const seen = new Set();
  let unknown = 0;
  for (const p of [...listed, ...own]) {
    // (a platform package of the machine that recorded it: the tree has musl's)
    let r = resolve(p);
    if (!byPath.has(r) && r.includes("-linux-x64-gnu")) r = resolve(r.replaceAll("-linux-x64-gnu", "-linux-x64-musl"));
    const f = byPath.get(r);
    if (!f || f[2] === 0o120777) { unknown++; continue; }
    if (!seen.has(r)) { seen.add(r); startOrder.push(r); }
  }
  if (!listed.length) console.warn("pack.mjs: no " + START_SET + " (node pack/start-set.mjs): the tree has no start set but WebDSH's packages");
  else if (unknown) console.log("pack.mjs: " + unknown + " paths of start-set.txt are not in the tree (left out or another install's)");
}

// The tree's entries and chunks: each chunk is whole entries, of chunkSize or a little more (an entry larger than that
// is one chunk), gzipped. The start set's entries come first, and its last chunk ends with them.
const chunkSize = Number(opt.chunk) * 1024 * 1024;
const raw = [[]];
let rawSize = 0;
const parts = [];
const index = [];
let size = 0;
const inStart = new Set(startOrder);
const ordered = [...startOrder.map((p) => byPath.get(p)), ...[...byPath.values()].filter((f) => !inStart.has(f[0])).sort((a, b) => (a[0] < b[0] ? -1 : 1))];
let startChunks = 0, startSize = 0;
for (const [i, [rel, data, mode]] of ordered.entries()) {
  if (i === startOrder.length && startOrder.length) {
    startChunks = raw.filter((e) => e.length).length;
    startSize = size;
    if (raw.at(-1).length) { raw.push([]); rawSize = 0; }
  }
  const p = Buffer.from(prefix + "/" + rel);
  const head = Buffer.alloc(12 + p.length);
  head.writeUInt32LE(p.length, 0);
  p.copy(head, 4);
  head.writeUInt32LE(mode, 4 + p.length);
  head.writeUInt32LE(data.length, 8 + p.length);
  if (rawSize >= chunkSize) { raw.push([]); rawSize = 0; }
  parts.push(head, data);
  raw.at(-1).push(head, data);
  rawSize += head.length + data.length;
  index.push([rel, mode, size + head.length, data.length, ...((mode & 0o170000) === 0o120000 ? [data.toString()] : [])]);
  size += head.length + data.length;
}
if (startOrder.length && startOrder.length === ordered.length) { startChunks = raw.filter((e) => e.length).length; startSize = size; }
const tree = Buffer.concat(parts, size);
rmSync(opt.out, { recursive: true, force: true });
mkdirSync(opt.out, { recursive: true });
const chunks = [];
let offset = 0;
for (const entries of raw.filter((e) => e.length)) {
  const c = Buffer.concat(entries), gz = gzipSync(c, { level: 9 }), sha256 = createHash("sha256").update(gz).digest("hex");
  const name = "dsh-tree." + sha256.slice(0, 16) + ".gz";
  writeFileSync(join(opt.out, name), gz);
  chunks.push({ url: name, size: gz.length, sha256, encoding: "gzip", offset, rawSize: c.length, rawSha256: createHash("sha256").update(c).digest("hex") });
  offset += c.length;
}
const indexJson = Buffer.from(JSON.stringify(index)), indexGz = gzipSync(indexJson, { level: 9 });
const indexSha = createHash("sha256").update(indexGz).digest("hex");
const indexName = "dsh-tree-index." + indexSha.slice(0, 16) + ".json.gz";
writeFileSync(join(opt.out, indexName), indexGz);
const manifest = {
  version: dsh.version, prefix, files: byPath.size, size: tree.length,
  sha256: createHash("sha256").update(tree).digest("hex"), chunks,
  index: { url: indexName, size: indexGz.length, sha256: indexSha, encoding: "gzip", rawSize: indexJson.length, rawSha256: createHash("sha256").update(indexJson).digest("hex") },
  start: { chunks: startChunks, files: startOrder.length, size: startSize },
};
writeFileSync(join(opt.out, "dsh-tree.json"), JSON.stringify(manifest, null, 2) + "\n");
const served = chunks.reduce((n, c) => n + c.size, 0);
const startServed = chunks.slice(0, startChunks).reduce((n, c) => n + c.size, 0);
console.log("DeepSeek Harness " + dsh.version + ": " + byPath.size + " files, " + (tree.length / 1048576).toFixed(1) + " MiB in " + chunks.length + " chunks (" + (served / 1048576).toFixed(1) + " MiB gzipped); the start set " + startOrder.length + " files, " + (startSize / 1048576).toFixed(1) + " MiB in the first " + startChunks + " (" + (startServed / 1048576).toFixed(1) + " MiB gzipped): " + opt.out + "/dsh-tree.json");
