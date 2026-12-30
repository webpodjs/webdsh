// "Open in WebCode" on the page's pod (packages/open-in-webcode): the Session header's action opens WebCode in a tab
// that attaches to a share of the page's pod (WebCode's openOnPod, WebPod's pod.share()). Needs a WebPod that shares
// its pods (0.8.0, or a checkout linked with scripts/link-webpod.mjs); skipped otherwise.
//
// - refused: WebCode's attach page (stood in for) refuses the pod: the action says why and opens a copy at the next
//   click. Needs no WebCode.
// - signed in to GitHub: the GitHub plugin's account goes with the share, to WebCode's origin (stood in for).
// - attached: with WEBDSH_E2E_WEBCODE, a local WebCode (its web/ dev server, with VITE_WEBCODE_ATTACH_ORIGINS listing
//   this page's origin) answers for https://code.webpod.top: its workbench shows the Session's folder from the pod.
//
// As deployed for Chromium the page is isolated by Document-Isolation-Policy, without COOP, so that the tabs it opens
// keep their opener: the tests serve it so (the dev server sends COOP and COEP). They need the full Chromium build
// (channel "chromium": the headless shell has no Document-Isolation-Policy), and Local Network Access off, as the page
// they serve has no address space of its own.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const WEBCODE = "https://code.webpod.top/";
const LOCAL_WEBCODE = process.env.WEBDSH_E2E_WEBCODE;

test.use({ channel: "chromium", launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"] } });
// (the shared mode is Chromium's: elsewhere the action opens a copy)
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

// The page's console, attached to a test that failed: what its start and the Host said (as the tests keep no trace
// with a key set).
let consoleLines: string[] = [];
test.beforeEach(({ page }) => {
  consoleLines = [];
  page.on("console", (m) => consoleLines.push(m.type() + " " + m.text()));
  page.on("pageerror", (e) => consoleLines.push("pageerror " + e.message));
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: consoleLines.join("\n"), contentType: "text/plain" });
});

/** The page as deployed for Chromium: Document-Isolation-Policy rather than COOP and COEP. */
async function isolateByDocumentPolicy(page: Page) {
  await page.route((url) => url.pathname === "/" && url.port === "8090", async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    delete headers["cross-origin-opener-policy"];
    delete headers["cross-origin-embedder-policy"];
    headers["document-isolation-policy"] = "isolate-and-require-corp";
    await route.fulfill({ response, headers });
  });
}

/** Boots the page without a key, makes a Session in a folder of the pod with one file, and returns the action. */
async function sessionAction(page: Page) {
  await isolateByDocumentPolicy(page);
  await page.goto("./");
  await page.addLocatorHandler(page.getByRole("dialog").getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  await page.addLocatorHandler(page.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
  // The Client with its plugins: a cold start (the Host tree downloaded, as in each test's new browser context) can
  // take longer than an action's timeout, so waited for up to most of the test's, as smoke.spec.ts's boot does.
  const choose = page.getByRole("button", { name: "Choose workspace" });
  await expect(choose).toBeVisible({ timeout: 150_000 });
  const shares = await page.evaluate(async () => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    await pod.fs.mkdir("/workspace/demo", { recursive: true });
    await pod.fs.writeFile("/workspace/demo/hello.txt", "hello\n");
    return typeof pod.share === "function";
  });
  test.skip(!shares, "the page's WebPod does not share its pods (WebPod 0.8.0)");
  // (DSH 0.4's "Select folder"; 0.2's "Select Workspace Directory")
  const dialog = page.getByRole("dialog", { name: /^(?:Select folder|Select Workspace Directory)$/ });
  // With a workspace already (the default one), the button opens a menu of them: its "Add workspace…". Without one,
  // Add workspace's list of the ways to add one (packages/workspace-sources), whose first is the pod's folder dialog.
  const add = page.getByRole("menuitem", { name: "Add workspace…" });
  const sources = page.getByRole("dialog", { name: "Add a workspace" });
  const any = add.or(sources).or(dialog);
  // (again, where a first-run dialog dismissed as it came closed the menu)
  await expect(async () => {
    if (!(await any.isVisible())) await choose.click();
    await expect(any).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  if (await add.isVisible()) await add.click();
  await expect(sources.or(dialog)).toBeVisible();
  if (await sources.isVisible()) await sources.getByRole("button").filter({ hasText: "Choose a folder of the pod" }).click();
  await expect(dialog).toBeVisible();
  // Its listing first. The dialog can render again while the path is typed (as its listing renders, or once the
  // preview notice is gone), which leaves its text box; Edit path, the path and Enter again until the dialog's
  // breadcrumb ends at the path's folder (as smoke.spec.ts's chooseWorkspace).
  await expect(dialog.getByText("Loading…")).toHaveCount(0);
  const input = dialog.getByRole("textbox", { name: "Edit path" });
  const folder = dialog.getByRole("navigation").getByRole("button", { name: "demo", exact: true });
  await expect(async () => {
    if (!(await input.count())) await dialog.getByRole("button", { name: "Edit path" }).click({ timeout: 2000 });
    await input.fill("/workspace/demo", { timeout: 2000 });
    await input.press("Enter", { timeout: 2000 });
    await expect(folder).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  const open = dialog.getByRole("button", { name: "Open" });
  await expect(open).toBeEnabled();
  await open.click();
  await expect(dialog).toHaveCount(0);
  const composer = page.getByRole("textbox", { name: /Describe what you want to build/ });
  await composer.click();
  await composer.pressSequentially("hello");
  await page.getByRole("button", { name: "Send message" }).click();
  return page.getByRole("button", { name: /WebCode/ }).first();
}

/** WebCode's attach page refusing the pod, as it does for an origin its deployment does not list. */
async function refusingAttachPage(context: BrowserContext) {
  await context.route(WEBCODE + "embed/attach.html?*", (route) => route.fulfill({
    contentType: "text/html",
    body: "<script>addEventListener('message', (e) => { e.ports[0]?.close(); opener.postMessage({ type: 'webcode-attach-result', error: e.origin + ' may not open WebCode on its pod' }, e.origin); });"
      + " opener.postMessage({ type: 'webcode-attach-ready', version: 1 }, '*');</script>",
  }));
}

test("looks as the Session header's other actions: a ghost button with its icon, in either theme", async ({ page }) => {
  const action = await sessionAction(page);
  await expect(action).toBeVisible();
  // (the Export beside it: packages/transfer's ghost button)
  const exportAction = page.getByRole("button", { name: /Export|导出/ }).first();
  await expect(exportAction).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.mouse.move(0, 0);
    const look = (b: typeof action) => b.evaluate((el) => { const s = getComputedStyle(el); return { background: s.backgroundColor, color: s.color, border: s.borderTopWidth }; });
    expect(await look(action)).toEqual(await look(exportAction));
    await expect(action.locator("svg")).toBeVisible();
    // (the header's actions around it, for a look: test-results/)
    const box = await action.boundingBox();
    if (box) await page.screenshot({ path: test.info().outputPath("header-" + scheme + ".png"), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 12), width: 520, height: box.height + 24 } });
  }
  // Narrow: its icon only, its name in its title and label.
  await expect(action.getByText("Open in WebCode")).toBeVisible();
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(action.getByText("Open in WebCode")).toBeHidden();
  await expect(action.locator("svg")).toBeVisible();
  await expect(action).toHaveAttribute("aria-label", /WebCode/);
});

test("refused: the action says why and opens a copy next", async ({ page, context }) => {
  await refusingAttachPage(context);
  const action = await sessionAction(page);
  await expect(action).toHaveText("Open in WebCode");
  const tab = context.waitForEvent("page");
  await action.click();
  await (await tab).waitForLoadState();
  await expect(action).toHaveText("Open a copy in WebCode");
  await expect(action).toHaveAttribute("title", /may not open WebCode on its pod/);
});

test("closed: WebCode's tab closed before it attached leaves the action on the pod, to try again", async ({ page, context }) => {
  // (the attach page, stood in for, says what WebCode's says when its tab goes: the SDK's ECANCELED)
  await context.route(WEBCODE + "embed/attach.html?*", (route) => route.fulfill({
    contentType: "text/html",
    body: "<script>addEventListener('message', (e) => { e.ports[0]?.close(); opener.postMessage({ type: 'webcode-attach-result', error: 'closed', code: 'ECANCELED' }, e.origin); });"
      + " opener.postMessage({ type: 'webcode-attach-ready', version: 1, features: ['pod.attach', 'github'] }, '*');</script>",
  }));
  const action = await sessionAction(page);
  await expect(action).toHaveText("Open in WebCode");
  const tab = context.waitForEvent("page");
  await action.click();
  await (await tab).waitForLoadState();
  await expect(action).toHaveAttribute("title", /WebCode's tab was closed before it opened/);
  await expect(action).toHaveText("Open in WebCode");
});

test("production WebCode: its attach page, on its own origin (partition shared), refuses this page's origin (EACCES): a copy next", async ({ page, context }) => {
  // (WebCode at https://code.webpod.top, as deployed: it takes pods from the origins its deployment lists, which the
  // dev server's is not; with WEBDSH_URL, a deployment's that it lists, it attaches instead)
  test.skip(!process.env.WEBDSH_E2E_PRODUCTION_WEBCODE, "WEBDSH_E2E_PRODUCTION_WEBCODE: against https://code.webpod.top");
  const action = await sessionAction(page);
  await expect(action).toHaveText("Open in WebCode");
  const tab = context.waitForEvent("page");
  await action.click();
  const webcode = await tab;
  await webcode.waitForLoadState();
  expect(new URL(webcode.url()).origin).toBe("https://code.webpod.top");
  await expect(action).toHaveAttribute("title", /WebCode does not take this site's pods/, { timeout: 60_000 });
  await expect(action).toHaveText("Open a copy in WebCode");
});

test("signed in to GitHub: the account goes with the share to WebCode's attach page", async ({ page, context }) => {
  // (the account goes into the vault through the page's own module, which only the dev server serves)
  test.skip(!!process.env.WEBDSH_URL, "against the dev server only");
  // The stand-in says what it was given (the token only as whether it is the account's) in its refusal, which the
  // action shows as its title.
  await context.route(WEBCODE + "embed/attach.html?*", (route) => route.fulfill({
    contentType: "text/html",
    body: "<script>addEventListener('message', (e) => { e.ports[0]?.close(); const g = e.data.github;"
      + " const said = g ? g.account.label + ' ' + g.account.id + ' ' + g.scopes.join(',') + ' ' + (g.accessToken === 'gho_webdshE2eNotAToken') : 'none';"
      + " opener.postMessage({ type: 'webcode-attach-result', error: 'github: ' + said }, e.origin); });"
      + " opener.postMessage({ type: 'webcode-attach-ready', version: 1 }, '*');</script>",
  }));
  const action = await sessionAction(page);
  await page.evaluate(async () => {
    const credentials = "/src/credentials.ts";
    const { vault } = await import(credentials);
    const v = await vault;
    const { version } = await v.readRecord("webdsh-github/account");
    const payload = { token: "gho_webdshE2eNotAToken", scopes: ["repo", "workflow", "user:email", "read:user"], user: { id: 1, login: "webdsh-e2e" } };
    if (!(await v.writeRecord("webdsh-github/account", { kind: "grant", payload }, version))) throw new Error("the record changed meanwhile");
  });
  await expect(action).toHaveText("Open in WebCode");
  const tab = context.waitForEvent("page");
  await action.click();
  await (await tab).waitForLoadState();
  await expect(action).toHaveAttribute("title", /github: webdsh-e2e 1 repo,workflow,user:email,read:user true/);
});

test("attached: WebCode's workbench on the Session's folder in the page's pod (WEBDSH_E2E_WEBCODE)", async ({ page, context }) => {
  test.skip(!LOCAL_WEBCODE, "WEBDSH_E2E_WEBCODE (a local WebCode's origin) is not set");
  const local = new URL(LOCAL_WEBCODE!).origin + "/";
  await context.route((url) => url.href.startsWith(WEBCODE), async (route) => {
    await route.fulfill({ response: await route.fetch({ url: local + route.request().url().slice(WEBCODE.length) }) });
  });
  const action = await sessionAction(page);
  await expect(action).toHaveText("Open in WebCode");
  const tab = context.waitForEvent("page");
  await action.click();
  const webcode = await tab;
  await expect(webcode.locator(".monaco-workbench")).toBeVisible({ timeout: 120_000 });
  await expect(webcode.getByRole("treeitem", { name: "hello.txt" })).toBeVisible({ timeout: 60_000 });
  // A terminal of WebCode, once the folder is trusted (it opens in Restricted Mode), runs in the page's pod: what it
  // writes is in the page's files, and what the page writes shows in WebCode's explorer (whose watcher is the server's).
  await webcode.keyboard.press("Control+Backquote");
  await webcode.getByRole("button", { name: "Trust Folder & Continue" }).click();
  const terminal = webcode.locator(".terminal-wrapper .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 120_000 });
  const pod = <T>(f: (pod: any) => Promise<T>) => page.evaluate(async (source) => {
    const p = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    return (0, eval)(source)(p);
  }, f.toString()) as Promise<T>;
  await expect.poll(async () => {
    await terminal.click();
    await webcode.keyboard.type("echo from-webcode > /workspace/demo/back.txt\n");
    return pod((p) => p.fs.readFile("/workspace/demo/back.txt", "utf8").catch(() => ""));
  }, { timeout: 120_000, intervals: [5000] }).toContain("from-webcode");
  await pod((p) => p.fs.writeFile("/workspace/demo/from-the-page.txt", "hi\n"));
  await expect(webcode.getByRole("treeitem", { name: "from-the-page.txt" })).toBeVisible({ timeout: 30_000 });
  await expect(action).toHaveText("Open in WebCode");
});
