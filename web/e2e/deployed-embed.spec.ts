// Embedding a deployment of WebDSH (WEBDSH_URL, as https://dsh-staging.webpod.top/): a site's page, made up here
// (https://embedder.test, which the tests answer for: its page, the SDK's build, WebPod's SDK), embeds it with the SDK,
// on WebPod's deployed execution origin. What embed.spec.ts checks against the dev server, against the deployed
// Worker, its partitions' hosts (as its /_partitions says: <key>-dsh.webpodapps.top) and their headers. Chromium only.
import { expect, test, type BrowserContext, type Frame, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEPLOYED = process.env.WEBDSH_URL;
const WEB = dirname(dirname(fileURLToPath(import.meta.url)));
const SDK = join(WEB, "..", "sdk", "lib");
const WEBPOD = join(WEB, "node_modules", "@webpodjs", "sdk", "dist");
const WEBPOD_VERSION = (JSON.parse(readFileSync(join(WEB, "webpod.json"), "utf8")) as { version: string }).version;
const SITE = "https://embedder.test";
const OTHER = "https://other.test";
const key = (origin: string) => createHash("sha256").update(origin).digest("hex").slice(0, 16);
/** The deployment's sites' partitions, as it says (/_partitions): a template with {key}. */
let partitions = "";
test.beforeAll(async () => {
  if (!DEPLOYED) return;
  partitions = ((await (await fetch(new URL("/_partitions", DEPLOYED))).json()) as { partitions: string }).partitions;
});
/** The site's partition of the deployment (<key>-dsh.webpodapps.top). */
const partition = (site: string) => new URL(partitions.replace("{key}", key(site))).origin;

test.use({ channel: "chromium" });
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");
test.skip(!DEPLOYED, "WEBDSH_URL: a deployment");
test.skip(!existsSync(join(SDK, "index.js")), "the SDK's build (npm --prefix sdk run build)");

let consoleLines: string[] = [];
test.beforeEach(({ context }) => {
  consoleLines = [];
  context.on("console", (m) => consoleLines.push(m.type() + " " + m.text()));
  context.on("weberror", (e) => consoleLines.push("pageerror " + e.error().message));
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: consoleLines.join("\n"), contentType: "text/plain" });
});

/** The made-up site's page: the SDK and WebPod's SDK, and the globals the tests drive it with. */
const APP = `
import { embed, openOnPod, podOptions } from "/sdk/index.js";
import { Pod } from "/webpod/index.js";
const origin = ${JSON.stringify(DEPLOYED ? new URL(DEPLOYED).origin : "")};
const EXEC = "https://webpodexec.top/webpod/v" + ${JSON.stringify(WEBPOD_VERSION)} + "/";
const events = [], asked = [];
let pod, dsh;
const options = (given) => {
  const { ownPod, credentials, ...rest } = given;
  return { ...rest, origin, height: 800, ...(credentials ? { credentials: Object.fromEntries(Object.entries(credentials).map(([k, v]) => [k, () => (asked.push(k), v)])) } : {}) };
};
Object.assign(globalThis, {
  embedderEvents: events,
  embedderAsked: asked,
  // (a host-only pod on WebPod's execution origin, its files there, as its Vite plugin's bootPod({ guest: false }) boots one)
  embedderPod: () => (pod ??= Pod.boot({
    // (no image: a host-only pod; podOptions' image is for one with Linux)
    ...podOptions({ origin }), image: undefined, guest: false, executionOrigin: EXEC + "sdk/exec-frame.html", persist: "embedder", isolation: "require",
    engine: { fs: { url: EXEC + "fs-worker/worker.js", init: { podId: "embedder", imageUrl: null, workspace: { localPaths: [] }, shares: ["webpod-home", "webpod-tmp", "webpod-tools"] } }, net: { url: EXEC + "net-worker/worker.js" } },
    hostExec: { node: true, workerUrl: EXEC + "host-exec/worker.js", tree: EXEC + "host-exec/tree.bin" },
  })),
  embedWebDSH: async (given) => {
    const o = options(given);
    dsh = await embed("dsh", given.ownPod ? { ...o, pod: await globalThis.embedderPod() } : o);
    for (const e of ["ready", "host.exit", "github.signout", "error"]) dsh.on(e, (data) => events.push({ event: e, data }));
    return true;
  },
  embedderOpenOnPod: async (given) => {
    try { await openOnPod(await globalThis.embedderPod(), options(given)); return true; } catch (e) { return e.code ?? String(e); }
  },
  embedderForeignConnect: (src) => new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.src = src;
    addEventListener("message", (event) => {
      if (event.source !== iframe.contentWindow || event.data?.type !== "webdsh-embed-ready") return;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (m) => resolve(m.data?.error?.code ?? "answered: " + JSON.stringify(m.data));
      iframe.contentWindow.postMessage({ type: "webdsh-embed-connect", version: 1 }, new URL(src).origin, [port2]);
      port1.postMessage({ id: 1, method: "config.apply", params: [{}] });
    });
    document.body.append(iframe);
  }),
});
`;
const HTML = '<!doctype html><meta charset="utf-8"><title>An embedding site</title><style>body{margin:0}</style><div id="dsh"></div><script type="module" src="/app.js"></script>';

/** The made-up sites' files, isolated by Document-Isolation-Policy, as a site's page in Chromium can be. */
async function serveSites(context: BrowserContext) {
  for (const site of [SITE, OTHER]) {
    await context.route(site + "/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const headers = { "Cross-Origin-Embedder-Policy": "require-corp", "Document-Isolation-Policy": "isolate-and-require-corp", "Cross-Origin-Resource-Policy": "cross-origin" };
      const file = (dir: string, rel: string) => {
        const f = join(dir, rel);
        if (!f.startsWith(dir) || !existsSync(f)) return route.fulfill({ status: 404, headers });
        return route.fulfill({ headers: { ...headers, "Content-Type": extname(f) === ".html" ? "text/html" : extname(f) === ".json" ? "application/json" : "text/javascript" }, body: readFileSync(f) });
      };
      if (path === "/") return route.fulfill({ headers: { ...headers, "Content-Type": "text/html" }, body: HTML });
      if (path === "/app.js") return route.fulfill({ headers: { ...headers, "Content-Type": "text/javascript" }, body: APP });
      if (path.startsWith("/sdk/")) return file(SDK, path.slice(5));
      if (path.startsWith("/webpod/")) return file(WEBPOD, path.slice(8));
      return route.fulfill({ status: 404, headers });
    });
  }
}

async function site(page: Page) {
  await serveSites(page.context());
  await page.goto(SITE + "/");
  await page.waitForFunction(() => typeof (globalThis as Record<string, unknown>).embedWebDSH === "function");
}

const evaluate = <T>(page: Page | Frame, name: string, arg?: unknown) => page.evaluate(([n, a]) => ((globalThis as unknown as Record<string, (a: unknown) => Promise<T>>)[n as string])(a), [name, arg] as const);

async function clientUp(page: Page, frame: ReturnType<Page["frameLocator"]> | Page) {
  await page.addLocatorHandler(frame.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  await page.addLocatorHandler(frame.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
  await expect(frame.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 200_000 });
}

test("own pod: the iframe, on the site's partition of the deployment, boots WebDSH there", async ({ page }) => {
  test.setTimeout(300_000);
  await site(page);
  await evaluate(page, "embedWebDSH", {});
  await clientUp(page, page.frameLocator("#dsh"));
  const frame = page.frames().find((f) => f.url().startsWith(partition(SITE)))!;
  expect(frame).toBeTruthy();
  const databases = await frame.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(databases).toContain("webdsh-credentials-" + key(SITE));
});

test("the site's pod: the Host runs there, with the site's credentials and GitHub session", async ({ page }) => {
  test.setTimeout(300_000);
  await site(page);
  const github = { accessToken: "gho_embedder0123456789", scopes: ["repo"], account: { id: 583231, label: "octocat" } };
  await evaluate(page, "embedWebDSH", { ownPod: true, github, credentials: { DEEPSEEK_API_KEY: "sk-embedder0123456789abcdef" }, plugins: [{ name: "is-number", version: "7.0.0" }] });
  const frame = page.frameLocator("#dsh");
  await clientUp(page, frame);
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { embedderAsked: string[] }).embedderAsked)).toContain("DEEPSEEK_API_KEY");
  await expect(frame.getByText(/embedder\.test/).first()).toBeVisible();
  const inPod = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { embedderPod: () => Promise<any> }).embedderPod();
    const ask = await pod.exec("sh", ["-c", "printf 'protocol=https\\nhost=github.com\\n\\n' | node /root/.webdsh/git-credential-github.mjs get"], { cwd: "/workspace" });
    return { credentials: ask.stdout as string, plugin: await pod.fs.readFile("/root/.dsh/profiles/webdsh/node_modules/is-number/package.json", "utf8").catch(() => "") };
  });
  expect(inPod.credentials).toContain("password=" + github.accessToken);
  expect(JSON.parse(inPod.plugin).version).toBe("7.0.0");
});

test("another site's frame in the site's page: its connection to the site's partition is refused", async ({ page }) => {
  await site(page);
  await page.evaluate((src) => new Promise<void>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.onload = () => resolve();
    document.body.append(iframe);
  }), OTHER + "/");
  const other = page.frames().find((f) => f.url().startsWith(OTHER))!;
  await other.waitForFunction(() => typeof (globalThis as Record<string, unknown>).embedderForeignConnect === "function");
  expect(await evaluate(other, "embedderForeignConnect", partition(SITE) + "/?embed=1&provision=1")).toBe("EACCES");
});

test("a tab of the site's partition: asks, attaches, and frames no execution origin", async ({ page, context }) => {
  test.setTimeout(300_000);
  await site(page);
  await evaluate(page, "embedderPod");
  const tab = context.waitForEvent("page");
  const opened = evaluate(page, "embedderOpenOnPod", {});
  const t = await tab;
  await t.waitForURL((url) => url.origin === partition(SITE));
  await t.getByRole("dialog").filter({ hasText: "embedder.test" }).getByRole("button", { name: /^(?:Open|打开)$/ }).click();
  expect(await opened).toBe(true);
  await clientUp(t, t);
  const framed = await t.evaluate(() => new Promise<string>((resolve) => {
    addEventListener("securitypolicyviolation", (e) => resolve("refused: " + (e as SecurityPolicyViolationEvent).effectiveDirective), { once: true });
    const iframe = document.createElement("iframe");
    iframe.src = "https://webpodexec.top/";
    iframe.onload = () => setTimeout(() => resolve("loaded"), 500);
    document.body.append(iframe);
    setTimeout(() => resolve("nothing"), 5000);
  }));
  expect(framed).toBe("refused: frame-src");
});
