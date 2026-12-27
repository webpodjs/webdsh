// WebDSH's smoke test: the page boots the pod, starts the Host in it and the Client on it, and the Client's connection
// to the Host holds; with DEEPSEEK_API_KEY set, one conversation that uses the file tools and open_preview.
//
// The key is read from the environment only: it is typed into the Client's own form (a password field), never written
// to a file or logged; with it set the tests keep no trace (playwright.config.ts), which would have it.
import { expect, test, type Page } from "@playwright/test";

/** The page's console, and waits for WebDSH's own lines ([webdsh] ...): a line that says the page failed fails them. */
function watch(page: Page) {
  const lines: string[] = [];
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

/** Loads the page, waits for the Host and the Client, and dismisses what the Client shows a new user first. */
async function boot(page: Page) {
  const log = watch(page);
  const host = log.until(/^\[webdsh\] host: \S+ listening on \d+ after \d+ ms$/);
  const client = log.until(/^\[webdsh\] Client boot after \d+ ms$/);
  await page.goto("./");
  const times = { host: Number(/after (\d+) ms/.exec(await host)![1]), client: Number(/after (\d+) ms/.exec(await client)![1]) };
  test.info().annotations.push({ type: "boot", description: "Host listening after " + times.host + " ms, Client boot after " + times.client + " ms" });
  // DeepSeek Harness's preview notice, the first time: shown a while after the boot, over whatever is there then
  await page.addLocatorHandler(page.getByRole("dialog").getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  return { log, times };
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

test("conversation: file tools and open_preview (DEEPSEEK_API_KEY)", async ({ page }) => {
  const key = process.env.DEEPSEEK_API_KEY;
  test.skip(!key, "DEEPSEEK_API_KEY is not set");
  test.setTimeout(420_000);
  await boot(page);
  await signIn(page, key!);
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

/** Stores the API key with the Client's own form: "Add API Key" of the first-run dialog, else of the account menu's "Sign in". */
async function signIn(page: Page, key: string) {
  const add = page.getByRole("button", { name: "Add API Key" });
  // (the first-run dialog comes once the Client knows there is no key: a while after the boot)
  if (!(await add.waitFor({ timeout: 30_000 }).then(() => true, () => false))) {
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign in" }).click();
  }
  await add.click({ timeout: 30_000 });
  // (a password field: no textbox role)
  const field = page.getByLabel("API key", { exact: true });
  await field.fill(key, { timeout: 30_000 });
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(field).toHaveCount(0, { timeout: 60_000 });
}

/** Picks a directory of the pod as the new session's workspace. */
async function chooseWorkspace(page: Page, path: string) {
  await page.getByRole("button", { name: "Choose workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Select Workspace Directory" });
  await dialog.getByRole("button", { name: "Edit path" }).click();
  await dialog.getByRole("textbox", { name: "Edit path" }).fill(path);
  await dialog.getByRole("textbox", { name: "Edit path" }).press("Enter");
  await dialog.getByRole("button", { name: "Open" }).click();
  await expect(dialog).toHaveCount(0);
}
