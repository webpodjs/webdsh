#!/usr/bin/env node
// Downloads npm's read-only tree of the WebPod release (webpod-images), SHA-256 checked, into .webpod/.
// A host-only pod needs no engine and no image: the host-exec Worker comes from the installed package.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "0.6.1";
const here = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(here, ".webpod");
const file = join(out, "npm-tree-" + VERSION + ".bin");
if (existsSync(file)) process.exit(0);

const base = "https://github.com/webpodjs/webpod-images/releases/download/v" + VERSION + "/";
const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ": HTTP " + res.status);
  return Buffer.from(await res.arrayBuffer());
};
const asset = "webpod-npm-tree-" + VERSION + ".bin";
const sums = (await get(base + "SHA256SUMS")).toString("utf8");
const expected = sums.split("\n").map((l) => l.trim().split(/\s+/)).find((p) => p[1]?.replace(/^\*/, "") === asset)?.[0];
const data = await get(base + asset);
const actual = createHash("sha256").update(data).digest("hex");
if (actual !== expected) throw new Error(asset + ": SHA-256 " + actual + ", expected " + expected);
mkdirSync(out, { recursive: true });
writeFileSync(file, data);
console.error("npm tree " + VERSION + ": " + file);
