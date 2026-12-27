#!/usr/bin/env node
// Runs the page on a WebPod built from source (a checkout of webpodjs/webpod, its develop branch say) instead of the
// release web/webpod.json pins: builds its SDK, Vite plugin and host exec (--no-build: as they are) and copies them over
// the installed ones, web/node_modules/@webpodjs/{sdk,vite-plugin}/dist and web/.webpod/host-exec. The originals are
// kept, and --restore puts them back.
//
//   node scripts/link-webpod.mjs ../../webpod [--no-build]
//   node scripts/link-webpod.mjs --restore
//
// The copy says it is the pinned release (src/version.js's VERSION), as a build from source says 0.0.0: the plugin
// serves the assets under that version, and an SDK of 0.0.0 has no preview origin of its own, so bootPod would register
// WebPod's preview service worker at the page's scope, in place of WebDSH's (README, "With a WebPod built from source").
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = dirname(dirname(fileURLToPath(import.meta.url)));
const KEEP = join(WEB, "node_modules", ".webdsh-webpod-release");
const { version } = JSON.parse(readFileSync(join(WEB, "webpod.json"), "utf8"));
// [what the checkout builds, where the page has it]
const PARTS = [
  ["packages/sdk/dist", "node_modules/@webpodjs/sdk/dist"],
  ["packages/vite-plugin/dist", "node_modules/@webpodjs/vite-plugin/dist"],
  ["packages/host-exec/dist", ".webpod/host-exec"],
];
const args = process.argv.slice(2);

if (args.includes("--restore")) {
  if (!existsSync(KEEP)) { console.error("link-webpod: nothing to restore (the page has the release)"); process.exit(0); }
  for (const [, to] of PARTS) {
    rmSync(join(WEB, to), { recursive: true, force: true });
    cpSync(join(KEEP, to), join(WEB, to), { recursive: true });
  }
  rmSync(KEEP, { recursive: true, force: true });
  console.error("link-webpod: the page has WebPod " + version + " again");
  process.exit(0);
}

const dir = args.find((a) => !a.startsWith("--"));
if (!dir) { console.error("usage: node scripts/link-webpod.mjs <webpod checkout> [--no-build] | --restore"); process.exit(2); }
const src = resolve(dir);
if (!existsSync(join(src, "packages/sdk/package.json"))) { console.error("link-webpod: " + src + " is no WebPod checkout"); process.exit(2); }
if (!existsSync(join(WEB, ".webpod/host-exec"))) execFileSync("node", [join(WEB, "scripts/fetch-webpod.mjs")], { stdio: "inherit" });
if (!args.includes("--no-build")) {
  for (const pkg of ["sdk", "vite-plugin", "host-exec"]) {
    console.error("link-webpod: building " + pkg);
    execFileSync("npm", ["run", "build"], { cwd: join(src, "packages", pkg), stdio: "inherit" });
  }
}
const rev = (() => { try { return execFileSync("git", ["-C", src, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "?"; } })();
if (!existsSync(KEEP)) for (const [, to] of PARTS) cpSync(join(WEB, to), join(KEEP, to), { recursive: true });
for (const [from, to] of PARTS) {
  if (!existsSync(join(src, from))) { console.error("link-webpod: " + from + " is not built"); process.exit(1); }
  rmSync(join(WEB, to), { recursive: true, force: true });
  cpSync(join(src, from), join(WEB, to), { recursive: true });
}
// A checkout without clang's wasm32 target (Apple's clang) builds host exec without its brotli and zstd codecs; a process
// that needs one then fails (DeepSeek Harness's first turn, say). The release's are of the same sources.
for (const codec of ["brotli.wasm", "zstd.wasm"]) {
  const to = join(WEB, ".webpod/host-exec", codec), release = join(KEEP, ".webpod/host-exec", codec);
  if (existsSync(to) || !existsSync(release)) continue;
  cpSync(release, to);
  console.error("link-webpod: " + codec + " is not built (no clang wasm32 target): the release's");
}
const versionFile = join(WEB, "node_modules/@webpodjs/sdk/dist/version.js");
writeFileSync(versionFile, readFileSync(versionFile, "utf8").replace(/VERSION = "[^"]*"/, "VERSION = " + JSON.stringify(version)));
// (Vite's prebundled dependencies are of the SDK that was there)
rmSync(join(WEB, "node_modules/.vite"), { recursive: true, force: true });
console.error("link-webpod: the page has WebPod " + rev + " from " + src + " (as " + version + "); --restore to undo");
