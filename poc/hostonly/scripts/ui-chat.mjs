// UI_SCRIPT for bench.mjs: one conversation turn in the DSH client with a file system tool, in /workspace.
// Writes /tmp/ui-chat-*.png and adds { chat } to the result line (bench.mjs prints it).
export default async function (ui, page, result) {
  const shot = async (n) => ui.screenshot({ path: "/tmp/ui-chat-" + n + ".png" });
  await ui.getByRole("button", { name: "Continue" }).click({ timeout: 3000 }).catch(() => {});
  await ui.locator("button").filter({ hasText: "New Session" }).click();
  // A profile that has a workspace already (a run before) opens the new session in it.
  const choose = ui.getByRole("button", { name: "Choose workspace" });
  if (await choose.isVisible({ timeout: 3000 }).catch(() => false)) await pickWorkspace(ui, choose, shot);
  await ui.waitForTimeout(1000);
  const input = ui.getByRole("textbox").last();
  const prompt = process.env.CHAT_PROMPT ?? "Create a file named hello.txt in the workspace containing exactly: hi from webpod. Then read it back and tell me its contents.";
  await input.fill(prompt);
  await shot(2);
  const t0 = Date.now();
  await input.press("Enter");
  // Done when the file is there (CHAT_FILE), then CHAT_SETTLE seconds for the turn's end.
  const path = process.env.CHAT_FILE ?? "/workspace/hello.txt";
  let file = null;
  for (let i = 0; i < Number(process.env.CHAT_WAIT ?? 120) && file === null; i++) {
    await ui.waitForTimeout(1000);
    // CHAT_APPROVE=1: allow what the turn asks for (a command without the sandbox).
    if (process.env.CHAT_APPROVE === "1") await ui.getByRole("button", { name: "Allow once" }).click({ timeout: 100 }).catch(() => {});
    file = await page.evaluate((p) => window.__pod.fs.readFile(p, "utf8").catch(() => null), path);
  }
  const fileAtMs = Date.now() - t0;
  await ui.waitForTimeout(Number(process.env.CHAT_SETTLE ?? 15) * 1000);
  await shot(3);
  result.chat = { file, fileAtMs, text: (await ui.locator("main").innerText().catch(() => "")).slice(-1500) };
}

async function pickWorkspace(ui, choose, shot) {
  await choose.click();
  const dialog = ui.getByRole("dialog");
  // The path field of the directory picker (its edit button, next to the breadcrumb).
  await dialog.locator("button").filter({ hasText: /^$/ }).first().click();
  const field = dialog.getByRole("textbox").first();
  await field.fill("/workspace");
  await field.press("Enter");
  await ui.waitForTimeout(500);
  await shot(1);
  await dialog.getByRole("button", { name: "Open" }).click();
}
