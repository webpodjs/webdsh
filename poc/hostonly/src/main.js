// Boots a host-only pod, mounts the DSH tree read-only at /opt/dsh and starts `dsh web` as a host process.
// Query: ?pod=<id> (persistent pod id), &args=<extra dsh args, comma separated>, &cmd=hmr (the HMR probe instead).
// The result is window.__result (timings in ms since navigation start), the log in <pre id="log">.
import { bootPod, preview } from "virtual:webpod";

const q = new URLSearchParams(location.search);
const podId = q.get("pod") ?? "dsh-poc";
const T = {};
const mark = (k) => (T[k] = Math.round(performance.now()));
const logEl = document.getElementById("log");
const log = (s) => { logEl.textContent += s + "\n"; console.log(s); };
const dec = new TextDecoder();
const pump = async (stream, tag, onText) => {
  for await (const chunk of stream) {
    const s = dec.decode(chunk, { stream: true });
    log(tag + s.trimEnd());
    onText?.(s);
  }
};

async function main() {
  mark("start");
  // The tree's chunks, from the Cache API when a run before put them there (as a deployed page would, by
  // content hash), else downloaded; in parallel with the pod's boot. The execution origin cannot fetch the app's
  // files (its CSP), so the page hands it the bytes.
  const manifestP = fetch("/dsh/tree.json").then((r) => r.json());
  const chunksP = manifestP.then(async (m) => {
    const cache = await caches.open("dsh-tree-" + m.version);
    let fromCache = 0;
    const bufs = await Promise.all(m.chunks.map(async (c) => {
      const url = "/dsh/" + c.url;
      let r = await cache.match(url);
      if (r) fromCache++;
      else { r = await fetch(url); await cache.put(url, r.clone()); }
      return r.arrayBuffer();
    }));
    mark("treeFetched");
    T.treeFromCache = fromCache + "/" + m.chunks.length;
    return bufs;
  });
  const pod = await bootPod({
    guest: false,
    id: podId,
    hostExec: { onLog: (level, text) => log("[host-exec " + level + "] " + text) },
  });
  mark("podReady");
  window.__pod = pod;
  const manifest = await manifestP;
  await pod.hostExec.addTree(await chunksP, { roots: manifest.roots });
  mark("treeAdded");

  const env = { DSH_HOME: "/root/.dsh", HOME: "/root", NARB_DISABLE_NATIVE_CACHE: "1", ...(q.get("timing") ? { DSH_POC_TIMING: "1" } : {}), ...(q.get("stats") ? { WEBPOD_HOST_STATS: "1", DSH_POC_EXIT: "1" } : {}), ...window.__DSH_POC_ENV };
  if (q.get("cmd") === "hmr") return hmrProbe(pod, env);
  if (q.get("cmd") === "exec") {
    const argv = JSON.parse(q.get("argv"));
    const r = await pod.exec(argv[0], argv.slice(1), { cwd: "/workspace", env });
    mark("execDone");
    window.__result = { T, exec: r };
    return;
  }

  const bin = q.get("entry") === "bin" ? manifest.prefix + "/node_modules/@deepseek-ai/dsh/lib/bin.js" : manifest.prefix + "-poc/dsh-entry.mjs";
  const extra = q.get("args") ? q.get("args").split(",") : [];
  const proc = pod.spawn("node", [bin, "web", "--no-open", "--host", "127.0.0.1", "--port", "4567", ...extra], { cwd: "/workspace", env });
  window.__proc = proc;
  log("runner: " + proc.runner);
  let url = null;
  const ready = new Promise((resolve) => {
    let buf = "";
    void pump(proc.stdout, "", (s) => {
      buf += s;
      const m = /dsh web: (http:\/\/\S+)/.exec(buf);
      if (m && !url) { url = m[1]; mark("dshListening"); resolve(); }
    });
  });
  void pump(proc.stderr, "[stderr] ");
  proc.exit.then((e) => { log("exit: " + JSON.stringify(e)); mark("exit"); window.__result = { ...(window.__result ?? {}), exit: e, T }; });
  await Promise.race([ready, proc.exit]);
  if (!url) return;
  if (q.get("ui")) {
    // The DSH client on the pod's preview, through the PoC's sign-in proxy (probe/auth-proxy.mjs).
    const proxy = pod.spawn("node", [manifest.prefix + "-poc/auth-proxy.mjs", url, "4568"], { cwd: "/workspace", env });
    await new Promise((resolve) => void pump(proxy.stdout, "[proxy] ", (s) => s.includes("auth-proxy:") && resolve()));
    void pump(proxy.stderr, "[proxy stderr] ");
    const base = await pod.net.expose(4568, preview);
    mark("previewExposed");
    window.__result = { T, url, preview: base };
    return;
  }
  const r = await pod.fetch(url, { redirect: "manual" });
  mark("firstResponse");
  // The page behind the token: the client's index.
  const loc = r.headers.get("location");
  const cookie = r.headers.get("set-cookie")?.split(";")[0];
  T.setCookieVisible = !!cookie;
  const idx = await pod.fetch(new URL(loc ?? "/", url).href, cookie ? { headers: { cookie } } : {});
  const html = await idx.text();
  mark("indexHtml");
  let mem = null;
  try { mem = await pod.hostExec._memReport({ timeoutMs: 5000 }); } catch (e) { mem = String(e); }
  window.__result = { T, url, firstStatus: r.status, indexStatus: idx.status, indexBytes: html.length, mem, runner: proc.runner };

  log(JSON.stringify(window.__result, null, 1));
}

// HMR probe: what DSH's HMR does to swap a module (drop it from the ESM loader's cache, import it again).
async function hmrProbe(pod, env) {
  const r = await pod.exec("node", ["/opt/dsh-poc/hmr-probe.mjs"], { cwd: "/workspace", env });
  window.__result = { T, hmr: r };
  log(JSON.stringify(window.__result, null, 1));
}

main().catch((e) => { log("FAILED: " + (e?.stack ?? e)); window.__result = { T, error: String(e?.message ?? e) }; });
