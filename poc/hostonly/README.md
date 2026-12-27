# PoC: DSH on a WebPod host-only pod

Runs DeepSeek Harness' `dsh web` (an npm release that runs on Node 22, `@deepseek-ai/dsh@0.2.1-rc.1`) as a host
process of a WebPod 0.6.1 host-only pod (no engine, no guest), and measures its start.

```sh
npm install
node scripts/patch-host-exec.mjs   # PoC only: see "Work-arounds"
node scripts/pack-dsh.mjs          # installs DSH from npm into .dsh/, packs public/dsh/ (read-only tree in chunks)
npx vite                           # http://localhost:5180, execution origin on 127.0.0.1:5182
node scripts/bench.mjs --fresh --runs 3 --hold 5   # headless Chromium; one JSON line per run
```

Page query: `pod=<id>` (pod id), `ui=1` (expose the client through the sign-in proxy and open it), `cmd=hmr`
(the HMR probe), `cmd=exec&argv=<JSON argv>` (run one command), `entry=bin` (start `lib/bin.js` itself).

## What it does

- `scripts/pack-dsh.mjs`: `npm install` + `npm dedupe` of the release, then a read-only tree in host-exec's format
  (u32 path length, path, u32 mode, u32 size, data per entry) under `/opt/dsh`, in 8 MiB chunks of whole entries.
  Left out: source maps, `.d.ts`, READMEs, the LibreOffice wasm kit, sherpa-onnx and native addons.
- `src/main.js`: fetches the chunks (Cache API after the first run) while `bootPod({ guest: false })` boots, hands
  them to `pod.hostExec.addTree` (the execution origin cannot fetch the app's files), and spawns `dsh web` with
  `DSH_HOME=/root/.dsh` (the pod's home share, kept in OPFS). Timings are `performance.now()` of the app page.
- `scripts/bench.mjs`: a persistent Chromium profile, so that later runs find the Cache API entries, the pod's
  storage and `$DSH_HOME`; Chromium's PSS from `/proc/<pid>/smaps_rollup`.

## Work-arounds (PoC only, not WebDSH code)

- `probe/dsh-entry.mjs`: host processes leave `import.meta.main` undefined, so `lib/bin.js` never calls
  `runCli()`; and host-exec's ESM resolution does not go through the cascaded loader's `resolve`/`resolveSync` unless
  a module hook is registered, which DSH's profile resolution replaces. The entry registers a pass-through
  `registerHooks` resolve hook and calls `runCli()`.
- `scripts/patch-host-exec.mjs`: a stand-in for `node-addon-require-builtin`'s native binding in the installed
  host-exec (`requireBuiltin` forwarding to node's internal require), with `NARB_DISABLE_NATIVE_CACHE=1`.
- `probe/auth-proxy.mjs`: dsh web signs browsers in with a cookie, which a WebPod preview cannot set (a service
  worker's responses set no cookies; `pod.fetch` does not show `Set-Cookie`). The proxy signs in with the launch
  token and forwards requests and WebSocket upgrades with the cookie.

These go away once WebPod has the changes; the probes stay as checks.
