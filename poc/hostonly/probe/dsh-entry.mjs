// Starts the dsh CLI as its bin does, with two work-arounds for WebPod 0.6.1's host processes (PoC only):
// - import.meta.main is undefined there (Node 22.18+ sets it), so lib/bin.js's `if (import.meta.main) await runCli()`
//   never runs: this entry calls runCli itself.
// - Without a module hook, host-exec's ESM resolver calls node's defaultResolve directly, not the cascaded loader's
//   resolve/resolveSync, which DSH's profile resolution replaces (dsh-app-boot installRuntimeInterception): a
//   pass-through registerHooks resolve hook makes host-exec go through the cascaded loader.
import { registerHooks } from "node:module";

if (process.env.DSH_POC_NO_HOOK !== "1") registerHooks({ resolve: (specifier, context, next) => next(specifier, context) });
const { runCli } = await import("/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
await runCli();
