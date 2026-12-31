// Embedding WebDSH (docs/embedding.md, sdk/): a page of another origin (e2e/embedder.html, on the dev server's
// other loopback name) embeds it with the SDK.
//
// - own pod: an iframe that boots a pod of its own, in the embedding site's partition: its vault is that partition's.
// - the site's pod: the Host runs in the embedding page's pod (a share), with the profile, the plugins (one from npm:
//   needs the network), the patch, the credentials and the GitHub session the page gives; git's credential helper
//   answers with that session.
// - a tab of the site's partition (<key>-<WebDSH's host>; here <key>.localhost): the user is asked first, then it attaches.
// - another site's frame in the site's page cannot drive the site's partition: its connection is refused.
// - in a page whose top level is of WebDSH's own site (webpod.top's), an embed does not start.
// - a tab takes the site's plugins, Client halves too, frames previews only (no execution origin: its storage there
//   would be one for all sites' tabs), shows a preview of the site's pod, and keeps no vault but its partition's.
//
// Served as deployed for Chromium (embed.ts, deploy/src/worker.js): the embedding page and WebDSH's are isolated by
// Document-Isolation-Policy rather than COOP (the dev server sends COOP and COEP), the embed is a cross-origin resource.
// Chromium only (the full build: the headless shell has no Document-Isolation-Policy).
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";

/** WebDSH, on the dev server's other name than the embedding page's. */
const DSH = "http://localhost:8090";
const EMBEDDER = "http://127.0.0.1:8090";
const key = (origin: string) => createHash("sha256").update(origin).digest("hex").slice(0, 16);

test.use({ channel: "chromium", launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"] } });
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");
test.skip(!!process.env.WEBDSH_URL, "against the dev server only");

let consoleLines: string[] = [];
test.beforeEach(({ context }) => {
  consoleLines = [];
  context.on("console", (m) => consoleLines.push(m.type() + " " + m.text()));
  context.on("weberror", (e) => consoleLines.push("pageerror " + e.error().message));
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: consoleLines.join("\n"), contentType: "text/plain" });
});

/**
 * The pages as deployed for Chromium: Document-Isolation-Policy, no COOP; the embed (and the tests' embedding page) a
 * cross-origin resource. And the dev execution origin as WebPod's deployed one is: any app's pages may frame it (the
 * dev server's lists its own two names, not the partitions').
 */
async function asDeployed(context: BrowserContext) {
  await context.route((url) => url.port === "8092" && url.pathname.endsWith("/sdk/webpod-exec.json"), (route) => route.fulfill({ contentType: "application/json", headers: { "Cross-Origin-Resource-Policy": "cross-origin" }, body: JSON.stringify({ hosts: ["*"] }) }));
  await context.route((url) => url.port === "8092" && url.pathname.endsWith("/sdk/exec-frame.html"), async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(/frame-ancestors [^;]*/, "frame-ancestors *");
    await route.fulfill({ response, headers });
  });
  await context.route((url) => url.port === "8090" && (url.pathname === "/" || url.pathname === "/e2e/embedder.html"), async (route) => {
    // (a site's partition, <key>.localhost, which the browser takes for a loopback name and Node does not)
    const url = new URL(route.request().url());
    const response = await route.fetch(url.hostname.endsWith(".localhost") ? { url: url.href.replace(url.host, "localhost:8090") } : {});
    const headers = { ...response.headers() };
    delete headers["cross-origin-opener-policy"];
    headers["cross-origin-embedder-policy"] = "require-corp";
    headers["document-isolation-policy"] = "isolate-and-require-corp";
    if (url.searchParams.get("embed") === "1" || url.pathname === "/e2e/embedder.html") headers["cross-origin-resource-policy"] = "cross-origin";
    // (a tab of a site's partition frames previews only: deploy/src/worker.js)
    else if (/^[0-9a-f]{16}\.localhost$/.test(url.hostname)) headers["content-security-policy"] = "frame-src https://*.webpodsandbox.top";
    await route.fulfill({ response, headers });
  });
}

async function embedder(page: Page) {
  await asDeployed(page.context());
  await page.goto(EMBEDDER + "/e2e/embedder.html?dsh=" + encodeURIComponent(DSH));
  await page.waitForFunction(() => typeof (globalThis as Record<string, unknown>).embedWebDSH === "function");
}

/** Past the Client's preview notice and first-run dialog, where they show. */
async function dismissDialogs(frame: ReturnType<Page["frameLocator"]>, page: Page) {
  await page.addLocatorHandler(frame.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  await page.addLocatorHandler(frame.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
}

const evaluate = <T>(page: Page, name: string, arg?: unknown) => page.evaluate(([n, a]) => ((globalThis as unknown as Record<string, (a: unknown) => Promise<T>>)[n as string])(a), [name, arg] as const);

test("own pod: an iframe of another site boots WebDSH in that site's partition", async ({ page }) => {
  test.setTimeout(300_000);
  await embedder(page);
  await evaluate(page, "embedWebDSH", {});
  const frame = page.frameLocator("#dsh");
  await dismissDialogs(frame, page);
  await expect(frame.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 200_000 });
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { embedderEvents: { event: string }[] }).embedderEvents.map((e) => e.event))).toContain("ready");
  // (the frame is on the site's partition, <key>.localhost)
  const dsh = page.frames().find((f) => new URL(f.url()).host === key(EMBEDDER) + ".localhost:8090")!;
  const databases = await dsh.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(databases).toContain("webdsh-credentials-" + key(EMBEDDER));
  expect(databases).not.toContain("webdsh-credentials");
});

test("the site's pod: the Host runs there, with the site's profile, plugin, credentials and GitHub session", async ({ page }) => {
  test.setTimeout(300_000);
  await embedder(page);
  const github = { accessToken: "gho_embedder0123456789", scopes: ["repo", "workflow", "user:email", "read:user"], account: { id: 583231, label: "octocat" } };
  await evaluate(page, "embedWebDSH", {
    ownPod: true,
    github,
    credentials: { DEEPSEEK_API_KEY: "sk-embedder0123456789abcdef" },
    profile: { name: "acme", bundles: ["acme-hello"], patch: "# the embedding site's patch\n" },
    plugins: [{ name: "is-number", version: "7.0.0" }, { name: "acme-hello", files: { "package.json": JSON.stringify({ name: "acme-hello", version: "1.0.0", type: "module", dsh: { bundle: { patch: "./cordis.patch.yml" } } }), "cordis.patch.yml": "[]\n" } }],
  });
  const frame = page.frameLocator("#dsh");
  await dismissDialogs(frame, page);
  await expect(frame.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 200_000 });
  // (the key the site gives: the first-run dialog does not ask for one, and the Host asked the site for it)
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { embedderAsked: string[] }).embedderAsked)).toContain("DEEPSEEK_API_KEY");
  await expect(frame.getByRole("button", { name: "Configure later", exact: true })).toHaveCount(0);
  await expect(frame.getByText(/On http:\/\/127\.0\.0\.1:8090's pod|运行在 http:\/\/127\.0\.0\.1:8090 的 Pod 上/)).toBeVisible();
  const inPod = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { embedderPod: () => Promise<any> }).embedderPod();
    const read = (p: string) => pod.fs.readFile(p, "utf8").catch((e: Error) => "missing: " + e.message);
    const ask = await pod.exec("sh", ["-c", "printf 'protocol=https\\nhost=github.com\\n\\n' | node /root/.webdsh/git-credential-github.mjs get"], { cwd: "/workspace" });
    return {
      manifest: JSON.parse(await read("/root/.dsh/profiles/acme/package.json")),
      plugin: await read("/root/.dsh/profiles/acme/node_modules/acme-hello/package.json"),
      fromNpm: await read("/root/.dsh/profiles/acme/node_modules/is-number/package.json"),
      patch: await read("/root/.dsh/profiles/acme/node_modules/webdsh-embed-config/cordis.patch.yml"),
      credentials: ask.stdout as string,
    };
  });
  expect(inPod.manifest.dsh.profile.bundles).toEqual(["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "@webdsh/dsh-bundle", "acme-hello", "webdsh-embed-config"]);
  expect(JSON.parse(inPod.plugin).name).toBe("acme-hello");
  // (from npm: its tarball, checked against the registry's integrity, through the pod's network)
  expect(JSON.parse(inPod.fromNpm).version).toBe("7.0.0");
  expect(inPod.manifest.dependencies).toEqual({ "is-number": "7.0.0", "acme-hello": "1.0.0" });
  expect(inPod.patch).toContain("the embedding site's patch");
  expect(inPod.credentials).toContain("username=octocat");
  expect(inPod.credentials).toContain("password=" + github.accessToken);
  // A session given no more: git gets none.
  await evaluate(page, "embedderSetGitHub", null);
  await expect.poll(async () => page.evaluate(async () => {
    const pod = await (globalThis as unknown as { embedderPod: () => Promise<any> }).embedderPod();
    return (await pod.exec("sh", ["-c", "printf 'protocol=https\\nhost=github.com\\n\\n' | node /root/.webdsh/git-credential-github.mjs get"], { cwd: "/workspace" })).stdout as string;
  }), { timeout: 30_000 }).not.toContain("password=");
  expect(await evaluate(page, "embedderDestroy", true)).toBe("EINVAL");
});

test("a tab of the site's partition: the user is asked first, then it attaches to the site's pod", async ({ page, context }) => {
  test.setTimeout(300_000);
  await embedder(page);
  await evaluate(page, "embedderPod");
  const tab = context.waitForEvent("page");
  const opened = evaluate(page, "embedderOpenOnPod", {});
  const site = await tab;
  // (the tab opens blank, at the click, then goes to the partition once its key is known)
  await site.waitForURL((url) => url.host === key(EMBEDDER) + ".localhost:8090");
  const ask = site.getByRole("dialog").filter({ hasText: "127.0.0.1:8090" });
  await expect(ask).toBeVisible({ timeout: 60_000 });
  await ask.getByRole("button", { name: /^(?:Open|打开)$/ }).click();
  expect(await opened).toBe(true);
  await site.addLocatorHandler(site.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  await site.addLocatorHandler(site.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
  await expect(site.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 200_000 });
  // It booted no pod of its own and opened no vault but its partition's; nothing in it can frame the execution origin.
  const databases = await site.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(databases).toContain("webdsh-credentials-" + key(EMBEDDER));
  expect(databases).not.toContain("webdsh-credentials");
  const framed = await site.evaluate(() => new Promise<string>((resolve) => {
    addEventListener("securitypolicyviolation", (e) => resolve("refused: " + (e as SecurityPolicyViolationEvent).effectiveDirective), { once: true });
    const iframe = document.createElement("iframe");
    iframe.src = "http://127.0.0.1:8092/";
    iframe.onload = () => setTimeout(() => resolve("loaded"), 500);
    document.body.append(iframe);
  }));
  expect(framed).toBe("refused: frame-src");
  // Nor a page of the site's Host (its paths, which the service worker answers from the site's pod): previews only.
  const fromHost = await site.goto("http://" + key(EMBEDDER) + ".localhost:8090/api/webdsh-no-such-page");
  expect(fromHost?.fromServiceWorker()).toBe(true);
  expect(fromHost?.headers()["content-security-policy"]).toContain("frame-src https://*.webpodsandbox.top;");
});

test("a tab of the site's partition takes the site's plugins, Client halves too, and shows a preview of the site's pod", async ({ page, context }) => {
  test.setTimeout(300_000);
  await embedder(page);
  await evaluate(page, "embedderPod");
  const tab = context.waitForEvent("page");
  const opened = evaluate(page, "embedderOpenOnPod", {
    plugins: [{ name: "acme-client", files: { "package.json": JSON.stringify({ name: "acme-client", version: "1.0.0", exports: { ".": "./index.js", "./client": "./client.js" }, dsh: { client: { platform: "web" } } }), "index.js": "", "client.js": "" } }],
  });
  const site = await tab;
  await site.waitForURL((url) => url.host === key(EMBEDDER) + ".localhost:8090");
  await site.getByRole("dialog").filter({ hasText: "127.0.0.1:8090" }).getByRole("button", { name: /^(?:Open|打开)$/ }).click();
  expect(await opened).toBe(true);
  const installed = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { embedderPod: () => Promise<any> }).embedderPod();
    return pod.fs.stat("/root/.dsh/profiles/webdsh/node_modules/acme-client/package.json").then(() => true, () => false);
  });
  expect(installed).toBe(true);
  // A web server of the site's pod, exposed from the tab (its relay is the tab's own) and framed there.
  const shown = await site.evaluate(async () => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    pod.spawn("node", ["-e", "require('http').createServer((q, s) => s.end('preview of the pod')).listen(8123, '127.0.0.1')"]);
    for (let i = 0; i < 100 && !(await pod.net.listening()).some((l: { port: number }) => l.port === 8123); i++) await new Promise((r) => setTimeout(r, 200));
    const url: string = await pod.net.expose(8123);
    const iframe = document.createElement("iframe");
    iframe.id = "e2e-preview";
    iframe.src = url;
    document.body.append(iframe);
    return url;
  });
  expect(new URL(shown).hostname).toMatch(/\.webpodsandbox\.top$/);
  await expect(site.frameLocator("#e2e-preview").getByText("preview of the pod")).toBeVisible({ timeout: 60_000 });
});

test("another site's frame in the site's page: its connection to the site's partition is refused", async ({ page }) => {
  await embedder(page);
  // (a frame of another origin, x.localhost, in the site's page)
  await page.evaluate((src) => new Promise<void>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.onload = () => resolve();
    document.body.append(iframe);
  }), "http://x.localhost:8090/e2e/embedder.html");
  const foreign = page.frames().find((f) => new URL(f.url()).host === "x.localhost:8090")!;
  await foreign.waitForFunction(() => typeof (globalThis as Record<string, unknown>).embedderForeignConnect === "function");
  const answer = await foreign.evaluate((src) => (globalThis as unknown as { embedderForeignConnect: (s: string) => Promise<string> }).embedderForeignConnect(src), "http://" + key(EMBEDDER) + ".localhost:8090/?embed=1&provision=1");
  expect(answer).toBe("EACCES");
});

test("in a page whose top level is of WebDSH's own site, an embed does not start", async ({ page }) => {
  await asDeployed(page.context());
  // (the top level: a host of the partition's own site, top.<key>.localhost as <key>-dsh.webpod.top's is webpod.top;
  // in it, the embedding site's page, whose embed is that partition)
  await page.goto("http://top." + key(EMBEDDER) + ".localhost:8090/e2e/embedder.html");
  await page.evaluate((src) => new Promise<void>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.onload = () => resolve();
    document.body.append(iframe);
  }), EMBEDDER + "/e2e/embedder.html?dsh=" + encodeURIComponent(DSH));
  const site = page.frames().find((f) => f.url().startsWith(EMBEDDER))!;
  await site.waitForFunction(() => typeof (globalThis as Record<string, unknown>).embedWebDSH === "function");
  const answer = await site.evaluate(() => (globalThis as unknown as { embedWebDSH: (g: unknown) => Promise<unknown> }).embedWebDSH({}).then(() => "started", (e: { code?: string }) => e.code ?? String(e)));
  expect(answer).toBe("EACCES");
});
