// GitHub sign-in (packages/github): its Settings page, the device code flow up to the code, and git's side in the pod: the
// helper git's global config names for https://github.com answers with the account the page's vault keeps, in DSH's
// sandbox too, and nothing once signed out.
//
// The sign-in itself needs a GitHub user at github.com/login/device: the test stops at the code and cancels. The account
// is put into the vault as the sign-in stores it (a made-up token, which GitHub refuses: the section then says to sign
// in again), against the dev server only (the page's own module).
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

/** Boots the page without a key, past the preview notice and the first-run dialog. */
async function boot(page: Page) {
  await page.goto("./");
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), async (b) => {
    await expect(b).toBeEnabled({ timeout: 30_000 });
    await b.click();
  });
  await page.addLocatorHandler(page.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
  await expect(page.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 150_000 });
}

/** Settings, GitHub: its section. */
async function githubSettings(page: Page) {
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(async () => {
    if (!(await settings.isVisible())) await page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 2000 });
    await settings.getByRole("button", { name: "GitHub", exact: true }).click({ timeout: 3000 });
    await expect(settings.getByText(/Not signed in|Signed in as|no longer accepts/).first()).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 90_000 });
  return settings;
}

/** Runs a host shell command in the pod. */
function sh(page: Page, command: string) {
  return page.evaluate(async (command) => {
    const pod = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
    const r = await pod.exec("sh", ["-c", command + " 2>&1"], { cwd: "/workspace" });
    return { code: r.code as number, out: r.stdout as string };
  }, command);
}

const HELPER = "/root/.webdsh/git-credential-github.mjs";
const ASK = "printf 'protocol=https\\nhost=github.com\\n\\n' | node " + HELPER + " get";
const SANDBOXED = "/opt/dsh/node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/landlock-run --ro / --rw /dev/null -- ";

test("github: the Settings page, the device code, and git's credentials from the vault", async ({ page }) => {
  test.skip(!!process.env.WEBDSH_URL, "against the dev server only");
  test.setTimeout(300_000);
  await boot(page);
  const settings = await githubSettings(page);
  await expect(settings.getByText("Not signed in", { exact: true })).toBeVisible();

  // git's global config names the helper, for https://github.com only; signed out, it answers nothing.
  await expect(async () => {
    const config = await sh(page, "git config --global --get credential.https://github.com.helper");
    expect(config.out.trim()).toBe('!node "' + HELPER + '"');
  }).toPass({ timeout: 60_000 });
  expect(await sh(page, ASK)).toEqual({ code: 0, out: "" });

  // The device code flow, through the deployed site's /_auth/github (VITE_WEBDSH_GITHUB_AUTH names another): the code shows, and the
  // sign-in is cancelled. (Where github.com cannot be reached, the section says so instead.)
  const popup = page.context().waitForEvent("page", { timeout: 30_000 }).catch(() => undefined);
  await settings.getByRole("button", { name: "Sign in to GitHub", exact: true }).click();
  const code = settings.getByText(/^Enter the code [A-Z0-9]{4}-[A-Z0-9]{4} on GitHub$/);
  const unreachable = settings.getByText("GitHub cannot be reached. Try again later.");
  await expect(code.or(unreachable)).toBeVisible({ timeout: 60_000 });
  test.info().annotations.push({ type: "device code", description: (await code.isVisible()) ? "shown" : "github.com unreachable" });
  if (await code.isVisible()) {
    const tab = await popup;
    // (signed out of github.com: its sign-in page first, which returns to it)
    expect(tab?.url()).toMatch(/^https:\/\/github\.com\/login(\/device|\?return_to=[^&]*login%2Fdevice)/);
    await tab?.close();
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(settings.getByText("Not signed in", { exact: true })).toBeVisible();
  }

  // An account in the vault, as the sign-in keeps it: the helper gives git its login and token, in DSH's sandbox too.
  await page.evaluate(async () => {
    const credentials = "/src/credentials.ts";
    const { vault } = await import(credentials);
    const v = await vault;
    const { version } = await v.readRecord("webdsh-github/account");
    const payload = { token: "gho_webdshE2eNotAToken", scopes: ["repo", "workflow"], user: { id: 1, login: "webdsh-e2e" } };
    if (!(await v.writeRecord("webdsh-github/account", { kind: "grant", payload }, version))) throw new Error("the record changed meanwhile");
  });
  expect(await sh(page, ASK)).toEqual({ code: 0, out: "username=webdsh-e2e\npassword=gho_webdshE2eNotAToken\n" });
  // (landlock-run says first when the kernel's Landlock is older than the one it was built for)
  const sandboxed = await sh(page, SANDBOXED + "sh -c \"" + ASK.replaceAll('"', '\\"') + "\"");
  expect(sandboxed.code, sandboxed.out).toBe(0);
  expect(sandboxed.out.replace(/^landlock-run: .*\n/m, "")).toBe("username=webdsh-e2e\npassword=gho_webdshE2eNotAToken\n");
  // (another host: nothing)
  expect(await sh(page, "printf 'protocol=https\\nhost=gitlab.com\\n\\n' | node " + HELPER + " get")).toEqual({ code: 0, out: "" });
  // Nothing of it in the pod's files.
  expect((await sh(page, "grep -rl gho_webdshE2eNotAToken /root /workspace; true")).out).toBe("");

  // The section shows the account (GitHub refuses the made-up token: sign in again; offline: signed in, not checked).
  await expect(settings.getByText(/GitHub no longer accepts the authorization of webdsh-e2e|Signed in as webdsh-e2e/)).toBeVisible({ timeout: 60_000 });
  const signOut = settings.getByRole("button", { name: "Sign out", exact: true });
  await signOut.click();
  // (signed in, it asks first)
  const confirm = page.getByRole("dialog", { name: "Sign out of GitHub?" }).getByRole("button", { name: "Sign out", exact: true });
  if (await confirm.isVisible({ timeout: 2000 }).catch(() => false)) await confirm.click();
  await expect(settings.getByText("Not signed in", { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(await sh(page, ASK)).toEqual({ code: 0, out: "" });
});
