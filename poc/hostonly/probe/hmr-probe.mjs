// What DSH's HMR (@deepseek-ai/dsh-hmr) relies on, checked on its own: node's ESM loader cache (the cascaded loader's
// loadCache, reached through node-addon-require-builtin), whose entries it reads (job.module.getNamespace(), the
// module graph) and deletes so that the next import() evaluates the file again; and require.cache for CommonJS.
// Prints one JSON line. DSH_NODE_MODULES: where node-addon-require-builtin is (default /opt/dsh/node_modules).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const nm = process.env.DSH_NODE_MODULES ?? "/opt/dsh/node_modules";
const out = {};
const step = async (name, fn) => { try { out[name] = await fn(); } catch (e) { out[name] = "ERROR " + (e?.message ?? e); } };
let internal;
await step("internals", () => {
  const { requireBuiltin } = createRequire(join(nm, "x.js"))("node-addon-require-builtin");
  internal = requireBuiltin("internal/modules/esm/loader").getOrInitializeCascadedLoader();
  return { loadCache: internal.loadCache?.constructor?.name ?? null, modern: "getOrCreateModuleJob" in internal };
});
const dir = join(process.cwd(), ".hmr-probe-" + process.pid);
mkdirSync(dir, { recursive: true });
const esm = join(dir, "a.mjs"), cjs = join(dir, "c.cjs"), url = pathToFileURL(esm).href;
writeFileSync(esm, "export const v = 1;\n");
await step("esmFirst", async () => (await import(url)).v);
await step("loadCacheAfterImport", () => {
  const job = internal?.loadCache && Map.prototype.get.call(internal.loadCache, url);
  const keys = internal?.loadCache ? [...Map.prototype.keys.call(internal.loadCache)] : [];
  return { entries: keys.length, has: !!job, namespace: job ? Object.values(job).some((j) => j?.module?.getNamespace?.()?.v === 1) : false };
});
writeFileSync(esm, "export const v = 2;\n");
await step("esmAgainCached", async () => (await import(url)).v);
await step("esmAfterEvict", async () => {
  if (internal?.loadCache) Map.prototype.delete.call(internal.loadCache, url);
  return (await import(url)).v;
});
await step("esmQueryBust", async () => (await import(url + "?t=" + Date.now())).v);
const require = createRequire(import.meta.url);
writeFileSync(cjs, "module.exports = 1;\n");
await step("cjsFirst", () => require(cjs));
writeFileSync(cjs, "module.exports = 2;\n");
await step("cjsAfterCacheDelete", () => { delete require.cache[cjs]; return require(cjs); });
console.log(JSON.stringify(out));
