#!/usr/bin/env node
// Runs the page in headless Chromium (a persistent profile: OPFS and the HTTP cache survive between runs) and
// prints window.__result. Expects `npx vite` on :5180.
//
//   node scripts/bench.mjs [--runs 3] [--fresh] [--query "pod=x&cmd=hmr"] [--profile /tmp/dsh-poc-profile]
import { readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const { values: opt } = parseArgs({
  options: {
    runs: { type: "string", default: "1" },
    fresh: { type: "boolean", default: false },
    query: { type: "string", default: "" },
    profile: { type: "string", default: "/tmp/dsh-poc-profile" },
    timeout: { type: "string", default: "180" },
    hold: { type: "string", default: "0" },
  },
});
const executablePath = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
if (opt.fresh) rmSync(opt.profile, { recursive: true, force: true });

// PSS of Chromium's processes (renderers, GPU, browser), in MiB.
const pss = () => {
  const out = execFileSync("sh", ["-c", "for p in $(pgrep -f chrome-linux); do awk '/^Pss:/{print $2}' /proc/$p/smaps_rollup 2>/dev/null; done"]).toString();
  return Math.round(out.split("\n").filter(Boolean).reduce((n, k) => n + Number(k), 0) / 1024);
};

for (let i = 0; i < Number(opt.runs); i++) {
  const ctx = await chromium.launchPersistentContext(opt.profile, { executablePath, headless: true, args: ["--no-sandbox"] });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.setViewportSize({ width: 1300, height: 1000 });
  page.on("console", (m) => process.env.VERBOSE && console.error("[page]", m.text()));
  // A DeepSeek API key for the conversation test (DSH_POC_KEY_FILE): into dsh web's environment, never in a URL.
  if (process.env.DSH_POC_KEY_FILE) {
    const key = readFileSync(process.env.DSH_POC_KEY_FILE, "utf8").trim();
    await page.addInitScript((k) => { window.__DSH_POC_ENV = { DEEPSEEK_API_KEY: k }; }, key);
  }
  const idle = pss();
  const t0 = Date.now();
  await page.goto("http://localhost:5180/?" + opt.query);
  await page.waitForFunction(() => window.__result, null, { timeout: Number(opt.timeout) * 1000, polling: 200 });
  const result = await page.evaluate(() => window.__result);
  const hold = Number(opt.hold);
  if (hold) await page.waitForTimeout(hold * 1000);
  if (result.preview) {
    // The client as a top-level page of the preview origin; the app's page keeps the pod.
    const ui = await ctx.newPage();
    ui.on("console", (m) => process.env.VERBOSE && console.error("[ui]", m.text()));
    const t1 = Date.now();
    await ui.goto(result.preview, { timeout: 120000 });
    await ui.waitForLoadState("networkidle", { timeout: 120000 }).catch(() => {});
    result.uiLoadMs = Date.now() - t1;
    await ui.waitForTimeout(Number(process.env.UI_WAIT ?? 5) * 1000);
    if (process.env.SHOT) await ui.screenshot({ path: process.env.SHOT });
    globalThis.__ui = ui;
    if (process.env.UI_SCRIPT) await (await import(process.env.UI_SCRIPT)).default(ui, page, result);
  } else if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  result.chromiumPssMiB = { beforeNavigation: idle, atResult: pss() };
  result.wallMs = Date.now() - t0;
  if (result.mem && typeof result.mem === "object") {
    result.memTotals = result.mem.totals;
    result.memWorkers = result.mem.workers?.map((w) => ({ pid: w.pid, argv: w.argv?.slice(1, 2).join(" "), heap: w.heap, wasmBytes: w.memories?.reduce((n, m) => n + (m.bytes ?? 0), 0), stuck: w.stuck }));
    result.pageHeapMiB = result.mem.page?.heap && Math.round(result.mem.page.heap.used / 1048576);
    delete result.mem;
  }
  console.log(JSON.stringify({ run: i + 1, ...result }));
  if (!result.T?.dshListening && !result.hmr) {
    console.error(await page.evaluate(() => document.getElementById("log").textContent.slice(-6000)));
  }
  await ctx.close();
}
