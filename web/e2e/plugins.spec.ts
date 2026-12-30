// What the webdsh bundle changes of DeepSeek Harness's Plugins page (packages/bundle, packages/hidden-plugins): the
// Codex and Claude Code subagents, which cannot run in a pod, are not offered; the web fetch provider is the DeepSeek
// Fetch API by default (a fetch from the pod is the browser's, which most sites refuse without CORS headers).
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

/** Boots the page without a key and opens the Plugins page, all of its lists shown. */
async function plugins(page: Page) {
  await page.goto("./");
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Preview Notice" }).getByRole("button", { name: "Continue", exact: true }), async (b) => {
    await expect(b).toBeEnabled({ timeout: 30_000 });
    await b.click();
  });
  await page.addLocatorHandler(page.getByRole("button", { name: "Configure later", exact: true }), (b) => b.click());
  await expect(page.getByRole("button", { name: "New session" }).first()).toBeVisible({ timeout: 150_000 });
  await page.getByRole("button", { name: "Plugins", exact: true }).first().click();
  // (the built-in Subagent plugin: the listing is in)
  await expect(page.getByText("Subagent", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  const more = page.getByRole("button", { name: /^Show \d+ more$/ });
  if (await more.isVisible()) await more.click();
}

test("plugins: the Codex and Claude Code subagents are not offered", async ({ page }) => {
  await plugins(page);
  await expect(page.getByText("Show less")).toBeVisible();
  await expect(page.getByText(/Codex|Claude Code/)).toHaveCount(0);
  await page.getByRole("button", { name: "More", exact: true }).first().click().catch(() => {});
  await expect(page.getByText(/Codex subagent|Claude Code subagent|Codex 子智能体|Claude Code 子智能体/)).toHaveCount(0);
});

test("web fetch: the DeepSeek Fetch API by default", async ({ page }) => {
  await plugins(page);
  await page.getByText("Web search and fetch", { exact: true }).first().click();
  await expect(page.getByText("Web fetch provider", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Web fetch provider DeepSeek Fetch API$/ }).or(page.getByRole("button", { name: "DeepSeek Fetch API", exact: true }))).toBeVisible();
});
