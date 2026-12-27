#!/usr/bin/env node
// Records the Host's start set: the files of the Host tree it opens from its start until it listens, in the order it
// first opens them. pack.mjs puts them in the tree's first chunks (the ones the page needs before the Host starts) and
// the rest after them. Linux only: it runs the Host on this machine's Node under strace, from an install of the release
// for this machine (its native addons: the Host tree has none), so every file the Host opens is seen, package.json
// files and data included, not only the modules it loads.
//
//   node pack/start-set.mjs [--stage .dsh-native-stage] [--profile web] [--out pack/start-set.txt] [--timeout 120]
//
// Writes the paths below the tree's prefix, one per line; a path of a copy npm nested is as this install has it
// (pack.mjs follows the tree's links), a platform package as this machine's (pack.mjs takes the tree's: musl's). WebDSH's own packages (packages/*) are not in it: pack.mjs adds their files.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url)), root = dirname(here);
const dsh = JSON.parse(readFileSync(join(root, "dsh.json"), "utf8"));
const { values: opt } = parseArgs({
  options: {
    stage: { type: "string", default: join(root, ".dsh-native-stage") },
    profile: { type: "string", default: "web" },
    out: { type: "string", default: join(here, "start-set.txt") },
    timeout: { type: "string", default: "120" },
  },
});
const READY = "\x1eWEBDSH-READY ", FATAL = "\x1eWEBDSH-FATAL ";

// The release for this machine, once per version.
const stage = opt.stage, stamp = join(stage, ".webdsh-stage.json");
const wanted = JSON.stringify({ version: dsh.version, packages: dsh.packages });
if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== wanted) {
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  writeFileSync(join(stage, "package.json"), JSON.stringify({ name: "webdsh-native-stage", private: true, type: "module", dependencies: Object.fromEntries(dsh.packages.map((p) => [p, dsh.version])) }, null, 2) + "\n");
  console.log("start-set.mjs: npm install " + dsh.packages.map((p) => p + "@" + dsh.version).join(" "));
  execFileSync("npm", ["install", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], { cwd: stage, stdio: "inherit" });
  writeFileSync(stamp, wanted);
}
copyFileSync(join(root, "host", "webdsh-host.mjs"), join(stage, "webdsh-host.mjs"));

// The Host, under strace, until it listens (a home of its own: a first start, as a new pod's).
const tmp = mkdtempSync(join(tmpdir(), "webdsh-start-set-"));
const log = join(tmp, "strace.log");
const host = spawn("strace", ["-f", "-qq", "-e", "trace=open,openat", "-o", log, process.execPath, join(stage, "webdsh-host.mjs"), "--profile", opt.profile, "--port", "0"], { env: { ...process.env, HOME: join(tmp, "home") }, stdio: ["ignore", "pipe", "inherit"], detached: true });
// (strace and the Host: one process group, ended together)
const stop = () => { try { process.kill(-host.pid, "SIGKILL"); } catch {} };
const said = await new Promise((resolve, reject) => {
  let out = "";
  const timer = setTimeout(() => reject(new Error("start-set.mjs: the Host did not listen within " + opt.timeout + " s")), Number(opt.timeout) * 1000);
  host.on("error", reject);
  host.on("exit", (code) => reject(new Error("start-set.mjs: the Host exited (" + code + ") before it listened")));
  host.stdout.on("data", (d) => {
    out += d;
    const line = out.split("\n").find((l) => l.startsWith(READY) || l.startsWith(FATAL));
    if (!line) return;
    clearTimeout(timer);
    if (line.startsWith(FATAL)) reject(new Error("start-set.mjs: the Host failed: " + line.slice(FATAL.length)));
    else resolve(line);
  });
}).finally(stop);
await new Promise((r) => (host.exitCode !== null || host.signalCode !== null ? r() : host.once("exit", r)));
void said;

// The files it opened (not directories, not those it failed to open) below the stage, first opens first.
const seen = new Set(), list = [];
for (const line of readFileSync(log, "utf8").split("\n")) {
  const m = /open(?:at)?\((?:AT_FDCWD, |\d+, )?"([^"]+)", ([^)]*)\) = (-?\d+)/.exec(line);
  if (!m || Number(m[3]) < 0 || m[2].includes("O_DIRECTORY") || !m[1].startsWith(stage + "/")) continue;
  const rel = m[1].slice(stage.length + 1);
  if (rel === "webdsh-host.mjs" || rel === "package.json" || rel.startsWith("node_modules/")) if (!seen.has(rel)) { seen.add(rel); list.push(rel); }
}
rmSync(tmp, { recursive: true, force: true });
writeFileSync(opt.out, list.join("\n") + "\n");
console.log("start-set.mjs: " + list.length + " files the Host opened before it listened (profile " + opt.profile + "): " + opt.out);
