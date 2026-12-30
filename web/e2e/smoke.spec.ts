// WebDSH's smoke test: the page boots the pod, starts the Host in it and the Client on it, and the Client's connection
// to the Host holds; with DEEPSEEK_API_KEY set, one conversation that uses the file tools and open_preview.
//
// The key is read from the environment only: it is typed into the Client's first-run dialog (a password field), never
// written to a file or logged; with it set the tests keep no trace (playwright.config.ts), which would have it.
import { expect, test, type Page } from "@playwright/test";

/** Every console watch() of the test: attached to a test that failed, whole (as the tests keep no trace with a key). */
let watched: string[][] = [];
test.beforeEach(() => {
  watched = [];
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: watched.map((l) => l.join("\n")).join("\n\n---\n\n"), contentType: "text/plain" });
});

/** The page's console, and waits for WebDSH's own lines ([webdsh] ...): a line that says the page failed fails them. */
function watch(page: Page) {
  const lines: string[] = [];
  watched.push(lines);
  const waits: { re: RegExp; resolve: (line: string) => void }[] = [];
  let fail!: (e: Error) => void;
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {});
  page.on("console", (m) => {
    const text = m.text();
    lines.push(m.type() + " " + text);
    if (m.type() === "error" && text.startsWith("[webdsh]")) fail(new Error(text));
    for (const w of waits) if (w.re.test(text)) w.resolve(text);
  });
  page.on("pageerror", (e) => lines.push("pageerror " + e.message));
  return {
    lines,
    until: (re: RegExp) => Promise.race([new Promise<string>((resolve) => waits.push({ re, resolve })), failed]),
    count: (re: RegExp) => lines.filter((l) => re.test(l)).length,
  };
}

/**
 * Loads the page, waits for the Host and the Client, and dismisses what the Client shows a new user first: its preview
 * notice, and its first-run dialog, which asks for the DeepSeek API key (stored with key, else "Configure later").
 */
async function boot(page: Page, key?: string) {
  const log = watch(page);
  const host = log.until(/^\[webdsh\] host: \S+ listening on \d+ after \d+ ms$/);
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await page.goto("./");
  const times = { host: Number(/after (\d+) ms/.exec(await host)![1]), client: Number(/after (\d+) ms/.exec(await client)![1]) };
  test.info().annotations.push({ type: "boot", description: "Host listening after " + times.host + " ms, Client boot after " + times.client + " ms" });
  await dismissPreviewNotice(page);
  // (shown while no model provider has a key: always, in a test's new browser context; once the Models settings have
  // loaded, which the preview notice can hold up. DSH skips it for the page's life when that load fails, or the key's
  // status cannot be read: the page's errors then say why)
  const dialog = firstRunDialog(page);
  await expect(dialog).toBeVisible({ timeout: 120_000 }).catch((e) => {
    throw new Error("no first-run dialog; the page's errors:\n" + log.lines.filter((l) => /^(error|pageerror) /.test(l)).join("\n"), { cause: e });
  });
  if (key) {
    await dialog.getByLabel("API key", { exact: true }).fill(key);
    await dialog.getByRole("button", { name: "Save and continue", exact: true }).click();
  } else {
    await dialog.getByRole("button", { name: "Configure later", exact: true }).click();
  }
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  return { log, times };
}

/** DeepSeek Harness's first-run dialog, which asks for the DeepSeek API key (its Models page's onboarding). */
function firstRunDialog(page: Page) {
  return page.getByRole("dialog", { name: "Add an API key to get started" });
}

/**
 * DeepSeek Harness's preview notice, the first time: shown a while after the boot, over whatever is there then; its
 * Continue can be disabled a while (DSH 0.4): clicked once it is enabled. Only that dialog's (another dialog's
 * Continue, disabled until it is filled in, would hold every action up).
 */
async function dismissPreviewNotice(page: Page) {
  const notice = page.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true });
  // After the handler, an action waits for the dialog to go: a click that did not close it (made as it opened, or one
  // that leads to another Continue) held that action up to its timeout. Clicked again until the dialog is gone.
  await page.addLocatorHandler(notice, async (b) => {
    await expect(b).toBeEnabled({ timeout: 30_000 });
    await expect(async () => {
      if (await b.isVisible()) await b.click({ timeout: 2_000 });
      await expect(b).toBeHidden({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
  });
}

test("boot: Host ready, Client mounted, connection up, without Linux", async ({ page }) => {
  const { log } = await boot(page);
  await expect(page.getByRole("button", { name: "New session" }).first()).toBeVisible();
  // (the composer, under the first-run dialog for a user who has no key yet)
  await expect(page.locator("[data-composer-input]")).toBeAttached();
  // The connection holds (its WebSocket over pod.net.webSocket): no reconnect for a while after the boot.
  await page.waitForTimeout(5000);
  await expect(page.getByText("Reconnecting")).toHaveCount(0);
  expect(log.count(/\[connection\] connection lost/), log.lines.join("\n")).toBe(0);
  // The Host's start needs no guest (an on-demand pod boots Linux for a command host processes cannot run).
  expect(log.count(/\[webdsh\] booting Linux/), log.lines.join("\n")).toBe(0);
  expect(await page.evaluate(async () => (await (globalThis as unknown as { __WEBDSH__: { pod: Promise<{ guestState: string }> } }).__WEBDSH__.pod).guestState)).toBe("none");
});

test("stall: a long task of the page's keeps the connection to the Host", async ({ page }) => {
  const { log } = await boot(page);
  // The page's WebSocket to the Host answers the Host's pings on the page's main thread: a stall of it longer than two
  // heartbeats of the Host's gateway dropped the connection (2 s each by default, 10 s in WebDSH's bundle).
  await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 7000); });
  await page.waitForTimeout(12_000);
  expect(log.count(/\[webdsh\] the page's main thread stalled \d+ ms/), log.lines.join("\n")).toBe(1);
  expect(log.count(/\[connection\] connection lost/), log.lines.join("\n")).toBe(0);
  await expect(page.getByText("Reconnecting")).toHaveCount(0);
});

test("chunk retry: a Host tree chunk that fails once (a 404 just after a deploy) is downloaded again", async ({ page, context }) => {
  // Every chunk's first request fails, as one of a deploy's new files can on an edge it has not reached yet.
  const seen = new Set<string>();
  await context.route(/\/dsh\/dsh-tree\.[0-9a-f]+\.gz$/, async (route) => {
    const url = route.request().url();
    if (seen.has(url)) return route.continue();
    seen.add(url);
    await route.fulfill({ status: 404, body: "" });
  });
  const { log } = await boot(page);
  expect(seen.size).toBeGreaterThan(0);
  expect(log.count(/^warning \[webdsh\] host tree: \S+: HTTP 404; trying again in 1 s$/)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "New session" }).first()).toBeVisible();
  await expect(page.locator(".webdsh-stale")).toHaveCount(0);
});

test("default workspace: the first start makes one in the pod's workspace", async ({ page }) => {
  await boot(page);
  // (the Client asks for it once it has no workspace: before, it said "Unable to create default workspace")
  const dir = "/workspace/deepseek-harness/default-workspace";
  await expect.poll(() => page.evaluate(async (dir) => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    return pod.fs.stat(dir).then((s: { type: string }) => s.type, () => null);
  }, dir), { timeout: 30_000 }).toBe("dir");
  await expect(page.getByText(/Unable to create default workspace/)).toHaveCount(0);
});

test("stored key: a key in the page's vault, as the former sign-in panel stored it, is used as it is", async ({ page, context }) => {
  // (the page's own module, as the dev server serves it: a deployment's is bundled)
  test.skip(!!process.env.WEBDSH_URL, "against the dev server only");
  await boot(page);
  // What WebDSH's sign-in panel did with a key, before the Client's own dialog asked for it: DEEPSEEK_API_KEY in the
  // vault. (A key of the right form only: nothing here sends it.)
  await page.evaluate(async () => {
    const credentials = "/src/credentials.ts";
    const { vault } = await import(credentials);
    await (await vault).set("DEEPSEEK_API_KEY", "sk-webdsh-e2e-stored-0000");
  });
  // The next visit: the page again, in the same browser profile, once this one is closed.
  await page.close();
  const next = await context.newPage();
  const log = watch(next);
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await next.goto("./");
  await client;
  await dismissPreviewNotice(next);
  await expect(next.getByRole("button", { name: "New session" }).first()).toBeVisible();
  // Settings, Models. (A click on Settings while the Client still loads its plugins can open nothing, and the preview
  // notice, once it shows, closes what was open: again until the page is there.)
  const settings = next.getByRole("dialog", { name: "Settings" });
  const configured = settings.getByRole("img", { name: "API key configured" });
  await expect(async () => {
    if (!(await settings.isVisible())) await next.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 2000 });
    await settings.getByRole("button", { name: "Models", exact: true }).click({ timeout: 3000 });
    await expect(configured).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 90_000 });
  await expect(firstRunDialog(next)).toHaveCount(0);
});

test("hard reload: a page loaded past the service worker still boots", async ({ page, context, browserName }) => {
  // (a reload that bypasses the cache and the service worker, as Shift+reload: Chromium's DevTools protocol)
  test.skip(browserName !== "chromium", "Chromium's DevTools protocol");
  await boot(page);
  const log = watch(page);
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  // The page then loads with no service worker controlling it, though one is active: until the page asked it to claim
  // the page, the Client waited for ever at "Loading plugins…" (its requests to the Host go through it).
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.reload", { ignoreCache: true });
  await client;
  await expect(page.getByRole("button", { name: "Choose workspace" })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
});

test("unclaimed page: a page the service worker does not take says so and reloads", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Chromium's DevTools protocol");
  // (two starts, the second after the 10 s the page waits for the worker: on a slow network, more than the default)
  test.setTimeout(300_000);
  // A service worker that does not answer the page's request to claim it (as one of a build before that request).
  await context.route((url) => url.pathname.endsWith("/webdsh-sw.js"), async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/self\.addEventListener\("message"/, "void (\"message\"");
    await route.fulfill({ response, body });
  });
  await boot(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.reload", { ignoreCache: true });
  const alert = page.locator(".webdsh-stale");
  await expect(alert).toContainText("WebDSH could not start", { timeout: 60_000 });
  // Reload: a page the active worker controls.
  const log = watch(page);
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await alert.getByRole("button", { name: "Reload" }).click();
  await client;
  await expect(page.getByRole("button", { name: "Choose workspace" })).toBeVisible();
});

test("terminal: a shell of the Session's in the right sidebar (node-pty)", async ({ page }) => {
  await boot(page);
  await chooseWorkspace(page, "/workspace");
  // (a Session: its first message, whose turn fails without a key)
  const composer = page.getByRole("textbox", { name: /Describe what you want to build/ });
  await composer.click();
  await composer.pressSequentially("hello");
  await page.getByRole("button", { name: "Send message" }).click();
  // DSH's terminals are node-pty's (dsh-subprocess-local), which WebPod's host exec takes by its addon's path: without
  // a file there, "terminals are unavailable" and no terminal opens.
  await page.getByRole("button", { name: "Open right sidebar" }).click();
  await page.getByRole("button", { name: "New terminal" }).first().click();
  const rows = page.locator(".xterm-rows").first();
  await expect(rows).toContainText("/workspace", { timeout: 60_000 });
  await page.locator(".xterm").first().click();
  await page.keyboard.type("echo term-ok-$((40+2))\n");
  await expect(rows).toContainText("term-ok-42");
});

test("tools: downloaded in the background, they run in DSH's sandbox", async ({ page }) => {
  test.setTimeout(360_000);
  const { log } = await boot(page);
  // The page installs the pod's lazy tool packages once the Client is up: WebPod's defaults and WebDSH's git and curl.
  if (!log.count(/\[webdsh\] tools: done after/)) await log.until(/^\[webdsh\] tools: done after \d+ ms$/);
  const packages = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    return (await pod.tools.list()).map((t: { name: string; lazy?: string }) => t.name + (t.lazy ? " (lazy)" : "")).sort();
  });
  expect(packages).toEqual(
    ["busybox", "coreutils", "curl", "git", "jq", "ripgrep"].map((t) => "@webpodjs/tool-" + t),
  );
  // In DSH's sandbox (landlock-run, read-only as its read-only mode runs a command): before, ls there failed with EACCES
  // (its first run downloads coreutils into ~/.webpod, which the sandbox denies).
  const runs = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    const sandboxed = "/opt/dsh/node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/landlock-run --ro / --rw /dev/null -- ";
    const out: Record<string, { code: number; out: string }> = {};
    for (const [k, cmd] of Object.entries({ ls: "ls /", git: "git --version", curl: "curl --version" })) {
      const r = await pod.exec("sh", ["-c", sandboxed + cmd + " 2>&1"], { cwd: "/workspace" });
      out[k] = { code: r.code, out: r.stdout };
    }
    return out;
  });
  expect(runs.ls.code, runs.ls.out).toBe(0);
  expect(runs.ls.out).toMatch(/\bworkspace\b/);
  expect(runs.git, runs.git.out).toMatchObject({ code: 0, out: expect.stringMatching(/^git version 2\.56\.1/m) });
  expect(runs.curl, runs.curl.out).toMatchObject({ code: 0, out: expect.stringMatching(/^curl 8\.23\.0/m) });
});

test("host stopped: the page says so, and its reload starts the Host again", async ({ page, browserName }) => {
  // (WebKit: after a kill of the Host, the tests that follow in the same browser fail at random (no notice, a page
  // that crashes, a boot that does not end): left out there)
  test.skip(browserName === "webkit", "WebKit: a killed Host's browser is not fit for the tests that follow");
  const { log } = await boot(page);
  // (the Host's SIGTERM, from a host shell of the pod: it exits as it does when stopped)
  await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    const proc = pod.spawn("sh", ["-c", "for p in $(ps | grep webdsh-host | grep -v grep | awk '{print $1}'); do kill $p; done"]);
    await proc.exit;
  });
  const alert = page.locator(".webdsh-stale");
  await expect(alert).toContainText("WebDSH's Host stopped", { timeout: 30_000 });
  expect(log.count(/^error \[webdsh\] the Host exited:/)).toBe(1);
  // (Playwright's Firefox loses track of this page once it reloads itself, as with page.reload: the reload's part
  // there is left out)
  if (browserName === "firefox") return;
  const next = watch(page);
  const client = next.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await alert.getByRole("button", { name: "Reload" }).click();
  await client;
  // (the composer, under the first-run dialog again: still no key)
  await expect(page.locator("[data-composer-input]")).toBeAttached();
  await expect(alert).toHaveCount(0);
});

test("two tabs: the second tab of the pod says it is open in the first, and boots once that one closes", async ({ page, context, browserName }) => {
  const { log: first } = await boot(page);
  // (Playwright's WebKit has no OPFS: each tab's pod is in memory, its own)
  test.skip(first.count(/OPFS sync access handles\) does not work here/) > 0, "no OPFS: a pod of each tab");
  const second = await context.newPage();
  const log = watch(second);
  await second.goto("./");
  // WebPod runs the pod's host processes in the tab that holds it only: the Host does not start here.
  const alert = second.locator(".webdsh-stale");
  await expect(alert).toContainText("WebDSH is already open in another tab", { timeout: 60_000 });
  expect(log.count(/\[webdsh\] the pod is open in another tab: /), log.lines.join("\n")).toBe(1);
  expect(log.count(/\[webdsh\] host: /), log.lines.join("\n")).toBe(0);
  // (Playwright's Firefox loses track of a page once it reloads itself: the rest is left out there)
  if (browserName === "firefox") return;
  // The first tab closes: this one takes the pod over and reloads, and the Host starts here.
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await page.close();
  await client;
  await expect(second.locator("[data-composer-input]")).toBeAttached();
  await expect(alert).toHaveCount(0);
});

test("conversation: file tools and open_preview (DEEPSEEK_API_KEY)", async ({ page }) => {
  const key = process.env.DEEPSEEK_API_KEY;
  test.skip(!key, "DEEPSEEK_API_KEY is not set");
  test.setTimeout(420_000);
  await boot(page, key);
  await chooseWorkspace(page, "/workspace");

  const marker = "webdsh-e2e-" + Math.random().toString(36).slice(2, 10);
  const port = 8123;
  const composer = page.getByRole("textbox", { name: /Describe what you want to build/ });
  await composer.click();
  await composer.pressSequentially(
    "Do these steps with your tools, without asking me anything: " +
      "1. Write the file /workspace/e2e/index.html whose whole content is <h1>" + marker + "</h1>. " +
      "2. Read the file back and check its content. " +
      "3. Start a static file server for /workspace/e2e on port " + port + " in the background " +
      "(node -e with node's http module; keep it running). " +
      "4. Call open_preview for port " + port + ". Then say done.",
  );
  await page.getByRole("button", { name: "Send message" }).click();

  // The file tools: the file is in the pod's workspace.
  await untilDone(page, "the file /workspace/e2e/index.html", 240_000, async () => (await page.evaluate(async (p) => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<{ fs: { readFile(path: string, enc: "utf8"): Promise<string> } }> } }).__WEBDSH__.pod;
    return pod.fs.readFile(p, "utf8").catch(() => "");
  }, "/workspace/e2e/index.html")).includes(marker));

  // open_preview: the Browser tab shows the page the server serves.
  await untilDone(page, "the preview of port " + port, 180_000, async () => {
    for (const f of page.frames()) {
      if (f !== page.mainFrame() && (await f.content().catch(() => "")).includes(marker)) return true;
    }
    return false;
  });
});

/** Waits for check() to be true, every 2 s; fails at once when the conversation's turn failed, with what it says. */
async function untilDone(page: Page, what: string, timeout: number, check: () => Promise<boolean>) {
  const end = Date.now() + timeout;
  const failed = page.getByText("This turn failed");
  for (;;) {
    if (await failed.count()) throw new Error("waiting for " + what + ": " + (await failed.first().locator("..").innerText()).replace(/\s+/g, " "));
    if (await check()) return;
    if (Date.now() > end) throw new Error("waiting for " + what + ": not there after " + timeout / 1000 + " s");
    await page.waitForTimeout(2000);
  }
}

/** Picks a directory of the pod as the new session's workspace. */
async function chooseWorkspace(page: Page, path: string) {
  // (DSH 0.4's "Select folder"; 0.2's "Select Workspace Directory")
  const dialog = page.getByRole("dialog", { name: /^(?:Select folder|Select Workspace Directory)$/ });
  // With a workspace already (the default one), the button opens a menu of them: its "Add workspace…". Without one,
  // Add workspace's list of the ways to add one (packages/workspace-sources), whose first is the pod's folder dialog.
  const add = page.getByRole("menuitem", { name: "Add workspace…" });
  const sources = page.getByRole("dialog", { name: "Add a workspace" });
  const any = add.or(sources).or(dialog);
  // (again, where a first-run dialog dismissed as it came closed the menu)
  await expect(async () => {
    if (!(await any.isVisible())) await page.getByRole("button", { name: "Choose workspace" }).click();
    await expect(any).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  if (await add.isVisible()) await add.click();
  await expect(sources.or(dialog)).toBeVisible();
  if (await sources.isVisible()) await sources.getByRole("button").filter({ hasText: "Choose a folder of the pod" }).click();
  await expect(dialog).toBeVisible();
  // Its listing first. The dialog can render again while the path is typed (as its listing renders, or once the
  // preview notice is gone), which leaves its text box; Edit path, the path and Enter again until the dialog's
  // breadcrumb ends at the path's folder.
  await expect(dialog.getByText("Loading…")).toHaveCount(0);
  const input = dialog.getByRole("textbox", { name: "Edit path" });
  const folder = dialog.getByRole("navigation").getByRole("button", { name: path.split("/").filter(Boolean).pop(), exact: true });
  await expect(async () => {
    if (!(await input.count())) await dialog.getByRole("button", { name: "Edit path" }).click({ timeout: 2000 });
    await input.fill(path, { timeout: 2000 });
    await input.press("Enter", { timeout: 2000 });
    await expect(folder).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  const open = dialog.getByRole("button", { name: "Open" });
  await expect(open).toBeEnabled();
  await open.click();
  await expect(dialog).toHaveCount(0);
}
