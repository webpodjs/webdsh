// Starts the dsh CLI as its bin does, with two work-arounds for WebPod 0.6.1's host processes (PoC only):
// - import.meta.main is undefined there (Node 22.18+ sets it), so lib/bin.js's `if (import.meta.main) await runCli()`
//   never runs: this entry calls runCli itself.
// - Without a module hook, host-exec's ESM resolver calls node's defaultResolve directly, not the cascaded loader's
//   resolve/resolveSync, which DSH's profile resolution replaces (dsh-app-boot installRuntimeInterception): a
//   pass-through registerHooks resolve hook makes host-exec go through the cascaded loader.
// DSH_POC_TIMING=1: process.uptime() at the entry, after lib/bin.js loaded, and when dsh web listens, on stderr.
import { registerHooks } from "node:module";

const timing = process.env.DSH_POC_TIMING === "1";
const t = (what) => timing && process.stderr.write("[timing] " + what + " " + Math.round(process.uptime() * 1000) + " ms\n");
t("entry");
if (process.env.DSH_POC_NO_HOOK !== "1") registerHooks({ resolve: (specifier, context, next) => next(specifier, context) });
const { runCli } = await import("/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
t("bin loaded");
if (timing) {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    if (String(chunk).includes("dsh web:")) {
      t("listening");
      // DSH_POC_EXIT=1: end there (WebPod's WEBPOD_HOST_STATS reports a process at its exit).
      if (process.env.DSH_POC_EXIT === "1") setImmediate(() => process.exit(0));
    }
    return write(chunk, ...rest);
  };
}
await runCli();
