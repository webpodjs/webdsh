// UI_SCRIPT for bench.mjs: screenshots and the visible controls, to find the conversation flow's controls.
export default async function (ui) {
  const shot = async (n) => ui.screenshot({ path: "/tmp/ui-" + n + ".png" });
  await ui.getByRole("button", { name: "Continue" }).click().catch(() => {});
  await ui.getByRole("button", { name: "Choose workspace" }).click();
  await ui.waitForTimeout(1000);
  await shot(2);
  console.error("buttons:", (await ui.getByRole("button").allInnerTexts()).join(" | "));
  console.error("menuitems:", (await ui.getByRole("menuitem").allInnerTexts()).join(" | "));
  console.error("options:", (await ui.getByRole("option").allInnerTexts()).join(" | "));
}
