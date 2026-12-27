#!/usr/bin/env node
// CPU profiles of the pod's host process Workers while dsh web starts: headless Chromium over raw CDP (every target
// auto-attached, flattened, so that the Workers of the execution origin's frame are reached), the V8 sampling
// profiler started in each host-exec Worker before it runs, stopped once the page has its result.
// Writes /tmp/dsh-prof/<n>.cpuprofile (load in Chrome DevTools) and prints a summary of the slowest.
//   node scripts/profile.mjs [--query "timing=1"] [--interval 100]
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({ options: { query: { type: "string", default: "timing=1" }, interval: { type: "string", default: "200" }, profile: { type: "string", default: "/tmp/dsh-prof-profile" } } });
const exe = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
rmSync("/tmp/dsh-prof", { recursive: true, force: true });
mkdirSync("/tmp/dsh-prof", { recursive: true });
const port = 9333;
const chrome = spawn(exe, ["--headless=new", "--no-sandbox", "--remote-debugging-port=" + port, "--user-data-dir=" + opt.profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await new Promise((r) => setTimeout(r, 100));
  try { wsUrl = (await (await fetch("http://127.0.0.1:" + port + "/json/version")).json()).webSocketDebuggerUrl; } catch {}
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const waiting = new Map(), handlers = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.reject(new Error(JSON.stringify(m.error))) : w.resolve(m.result); }
  else for (const h of handlers) h(m);
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const i = ++id;
  waiting.set(i, { resolve, reject });
  ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const profiled = new Map(); // sessionId -> url
let pageSession;
handlers.push(async (m) => {
  if (m.method !== "Target.attachedToTarget") return;
  const { sessionId, targetInfo } = m.params;
  try {
    if (targetInfo.type === "worker" && /host-exec\/worker\.js/.test(targetInfo.url)) {
      await send("Profiler.enable", {}, sessionId);
      await send("Profiler.setSamplingInterval", { interval: Number(opt.interval) }, sessionId);
      await send("Profiler.start", {}, sessionId);
      profiled.set(sessionId, targetInfo.url);
    }
    if (targetInfo.type !== "worker" || true) await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId).catch(() => {});
  } finally {
    await send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {});
  }
});
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
pageSession = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, pageSession);
await send("Runtime.enable", {}, pageSession);
await send("Page.enable", {}, pageSession);
await send("Page.navigate", { url: "http://localhost:5180/?" + opt.query }, pageSession);
let result;
for (let i = 0; i < 600 && !result; i++) {
  await new Promise((r) => setTimeout(r, 200));
  const r = await send("Runtime.evaluate", { expression: "JSON.stringify(window.__result ?? null)", returnByValue: true }, pageSession).catch(() => null);
  const v = r?.result?.value && JSON.parse(r.result.value);
  if (v) result = v;
}
console.log(JSON.stringify({ T: result?.T }));
let n = 0;
for (const [sessionId, url] of profiled) {
  const p = await send("Profiler.stop", {}, sessionId).catch((e) => ({ error: String(e) }));
  if (!p.profile) continue;
  const file = "/tmp/dsh-prof/" + n++ + ".cpuprofile";
  writeFileSync(file, JSON.stringify(p.profile));
  const total = (p.profile.endTime - p.profile.startTime) / 1000;
  console.log(file, url.slice(-40), Math.round(total) + " ms profiled, " + p.profile.samples.length + " samples");
}
ws.close();
chrome.kill();
