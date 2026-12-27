#!/usr/bin/env node
// Summary of a .cpuprofile (scripts/profile.mjs): self time by category and the top functions by self and by total.
//   node scripts/profile-summary.mjs <file.cpuprofile> [--top 40] [--from-ms 0] [--to-ms inf]
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: { top: { type: "string", default: "40" } } });
const p = JSON.parse(readFileSync(positionals[0], "utf8"));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const self = new Map();
for (let i = 0; i < p.samples.length; i++) {
  const dt = (p.timeDeltas[i + 1] ?? p.timeDeltas[i] ?? 0) / 1000;
  self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + dt);
}
const cat = (cf) => {
  const u = cf.url;
  if (!u) return cf.functionName.startsWith("(") ? cf.functionName : "native/builtin";
  if (u.startsWith("node:")) return "node lib";
  if (/host-node[^/]*\.js/.test(u)) return "host-exec (host-node.js)";
  if (/worker\.js$/.test(u)) return "host-exec (worker.js)";
  if (u.startsWith("blob:")) return "blob module";
  if (u.includes("/opt/dsh/node_modules/@deepseek-ai/")) return "dsh @deepseek-ai";
  if (u.includes("/opt/dsh/")) return "dsh deps";
  return "host-exec " + u.replace(/^.*\/host-exec\//, "");
};
const cats = new Map(), fns = new Map(), totals = new Map();
let all = 0;
for (const [id, ms] of self) {
  const n = byId.get(id), c = cat(n.callFrame);
  all += ms;
  cats.set(c, (cats.get(c) ?? 0) + ms);
  const key = n.callFrame.functionName + " " + n.callFrame.url.replace(/^.*\//, "") + ":" + n.callFrame.lineNumber;
  fns.set(key, (fns.get(key) ?? 0) + ms);
  // total: every distinct frame on the stack
  const seen = new Set();
  for (let x = id; x !== undefined; x = parent.get(x)) {
    const f = byId.get(x).callFrame, k = f.functionName + " " + f.url.replace(/^.*\//, "") + ":" + f.lineNumber;
    if (seen.has(k)) continue;
    seen.add(k);
    totals.set(k, (totals.get(k) ?? 0) + ms);
  }
}
const busy = all - (cats.get("(idle)") ?? 0);
console.log("profiled " + Math.round(all) + " ms, not idle " + Math.round(busy) + " ms");
for (const [c, ms] of [...cats].sort((a, b) => b[1] - a[1])) console.log("  " + c.padEnd(28) + String(Math.round(ms)).padStart(6) + " ms");
const top = Number(opt.top);
if (process.env.CAT) {
  const want = process.env.CAT, m = new Map();
  for (const [id, ms] of self) { const n = byId.get(id); if (cat(n.callFrame) !== want) continue; const k = n.callFrame.functionName + " " + n.callFrame.url.replace(/^.*\//, "") + ":" + n.callFrame.lineNumber; m.set(k, (m.get(k) ?? 0) + ms); }
  console.log("top self in " + want + ":");
  for (const [k, ms] of [...m].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log("  " + String(Math.round(ms)).padStart(6) + " " + k);
  process.exit(0);
}
console.log("top self:");
for (const [k, ms] of [...fns].filter(([k]) => !k.startsWith("(idle)")).sort((a, b) => b[1] - a[1]).slice(0, top)) console.log("  " + String(Math.round(ms)).padStart(6) + " " + k);
console.log("top total:");
for (const [k, ms] of [...totals].filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(root)")).sort((a, b) => b[1] - a[1]).slice(0, top)) console.log("  " + String(Math.round(ms)).padStart(6) + " " + k);
