// The editor (packages/editor) and full access (packages/full-access): Settings' "Open configuration file" opens the
// profile's patch in an editor tab of the right Sidebar, whose Save writes it into the pod; xdg-open in the pod opens a
// file there too; the Session runs at full access, and the permission picker is gone.
import { expect, test, type Page } from "@playwright/test";

let consoleLines: string[] = [];
test.beforeEach(({ page }) => {
  consoleLines = [];
  page.on("console", (m) => consoleLines.push(m.type() + " " + m.text()));
  page.on("pageerror", (e) => consoleLines.push("pageerror " + e.message));
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: consoleLines.join("\n"), contentType: "text/plain" });
});

/** Runs a host shell command in the pod. */
function sh(page: Page, command: string) {
  return page.evaluate(async (command) => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    const r = await pod.exec("sh", ["-c", command + " 2>&1"], { cwd: "/workspace" });
    return { code: r.code as number, out: r.stdout as string };
  }, command);
}

const PATCH = "/root/.dsh/profiles/webdsh/cordis.patch.yml";

/** Boots the page without a key and starts a Session in the default workspace (its turn fails without a key). */
async function session(page: Page) {
  await page.goto("./");
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), async (b) => {
    await expect(b).toBeEnabled({ timeout: 30_000 });
    await b.click();
  });
  const firstRun = page.getByRole("dialog", { name: "Add an API key to get started" });
  await expect(firstRun).toBeVisible({ timeout: 150_000 });
  await firstRun.getByRole("button", { name: "Configure later", exact: true }).click();
  await expect(firstRun).toHaveCount(0);
  const composer = page.getByRole("textbox", { name: /Describe what you want to build/ });
  const send = page.getByRole("button", { name: "Send message" });
  await expect(async () => {
    if (!(await send.isEnabled())) {
      await composer.click({ timeout: 2000 });
      await composer.pressSequentially("hello", { timeout: 2000 });
    }
    await expect(send).toBeEnabled({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await send.click();
  await expect(page.getByRole("button", { name: "Send message" }).or(page.getByRole("button", { name: /Stop/ })).first()).toBeVisible();
}

/** The editor tab of a file: its chip in the right Sidebar. */
function editorTab(page: Page, name: string) {
  return page.getByRole("tab", { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
}

test("editor: Settings' configuration file opens in the Sidebar, and Save writes it", async ({ page }) => {
  test.setTimeout(300_000);
  await session(page);

  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(async () => {
    if (!(await settings.isVisible())) await page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 2000 });
    await settings.getByRole("button", { name: "Open configuration file", exact: true }).click({ timeout: 3000 });
  }).toPass({ timeout: 90_000 });
  await expect(settings).toHaveCount(0, { timeout: 15_000 });
  await expect(editorTab(page, "cordis.patch.yml").first()).toBeVisible({ timeout: 15_000 });
  const editor = page.getByRole("textbox", { name: PATCH });
  await expect(editor).toBeVisible();

  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\n# from the editor\n");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await sh(page, "cat " + PATCH)).out, { timeout: 15_000 }).toContain("# from the editor");
});

test("editor: xdg-open in the pod opens a file there; a change elsewhere is taken in", async ({ page }) => {
  test.setTimeout(300_000);
  await session(page);
  await sh(page, "printf 'one\\n' > /workspace/note.md");
  await expect(async () => {
    const r = await sh(page, "node /root/.webdsh/bin/xdg-open /workspace/note.md");
    expect(r, r.out).toEqual({ code: 0, out: "" });
  }).toPass({ timeout: 60_000 });
  await expect(editorTab(page, "note.md").first()).toBeVisible({ timeout: 15_000 });
  const editor = page.getByRole("textbox", { name: "/workspace/note.md" });
  await expect(editor).toContainText("one");
  await sh(page, "printf 'two\\n' > /workspace/note.md");
  await expect(editor).toContainText("two", { timeout: 15_000 });
  // (not a file: xdg-open's exit codes)
  expect((await sh(page, "node /root/.webdsh/bin/xdg-open /workspace/missing.md")).code).toBe(2);
  expect((await sh(page, "node /root/.webdsh/bin/xdg-open https://example.com/")).code).toBe(3);
});

test("full access: a new Session runs at full access", async ({ page }) => {
  test.setTimeout(300_000);
  await session(page);
  // The Session's log records its preset: full access, never another.
  // (the permission picker is off: the composer has no permission control)
  await expect(page.getByRole("button", { name: /Permission|workspace-write|Full access/i })).toHaveCount(0);
  // The Session's permission, as its projection cache keeps it: full access, never another preset.
  const presets = "grep -rhoE 'danger-full-access|workspace-write|read-only' /root/.dsh/storages/session_projcache 2>/dev/null | sort -u";
  await expect.poll(async () => (await sh(page, presets)).out.trim(), { timeout: 30_000 }).toBe("danger-full-access");
});
