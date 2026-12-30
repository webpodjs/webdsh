// Files between the user's machine and the pod (packages/transfer): a workspace imported from a ZIP file, files uploaded
// in the files page, a folder downloaded from the tree's menu, and the Session's workspace exported as a ZIP file, into
// the save dialog's file (File System Access, stood in for) and, without that dialog, as a download.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";

let consoleLines: string[] = [];
test.beforeEach(({ page }) => {
  consoleLines = [];
  page.on("console", (m) => consoleLines.push(m.type() + " " + m.text()));
  page.on("pageerror", (e) => consoleLines.push("pageerror " + e.message));
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) await info.attach("console", { body: consoleLines.join("\n"), contentType: "text/plain" });
});

/** A ZIP file of stored entries, as an archiver of a folder writes it (with macOS's resource forks). */
function storedZip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), crc = crc32(d);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(d.length, 18); local.writeUInt32LE(d.length, 22); local.writeUInt16LE(n.length, 26);
    parts.push(local, n, d);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(d.length, 20); entry.writeUInt32LE(d.length, 24); entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, n);
    offset += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  const count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

/** The names in a ZIP file's central directory. */
function zipNames(zip: Buffer): string[] {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end, "no end of central directory").toBeGreaterThan(0);
  const names: string[] = [];
  for (let at = zip.readUInt32LE(end + 16), i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const length = zip.readUInt16LE(at + 28);
    names.push(zip.subarray(at + 46, at + 46 + length).toString("utf8"));
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return names.sort();
}

/** unzip's test of an archive, where unzip is installed. */
function unzipTest(zip: Buffer) {
  const file = test.info().outputPath("check.zip");
  writeFileSync(file, zip);
  try { execFileSync("unzip", ["-v"], { stdio: "ignore" }); } catch { return; }
  expect(execFileSync("unzip", ["-t", file], { encoding: "utf8" })).toContain("No errors detected");
}

/**
 * Picks files with the browser's file picker that a click opens. (Playwright's Firefox fails to hand files to this
 * page's file chooser, "frame.domWindow() is undefined": there the picker's input, which the plugin keeps in the page's
 * body until its next pick, takes them.)
 */
async function pick(page: Page, click: () => Promise<void>, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  if (test.info().project.name === "firefox") {
    await click();
    await page.locator("body > input[type=file]").setInputFiles(files);
    return;
  }
  const chooser = page.waitForEvent("filechooser");
  await click();
  await (await chooser).setFiles(files);
}

/**
 * Opens a button's menu and returns its item. Again until the item shows: a dialog of the Client's first start (its
 * preview notice) can open over the menu, and the click that closes it closes the menu too.
 */
async function menuItem(page: Page, button: Locator, name: string) {
  const item = page.getByRole("menuitem", { name });
  await expect(async () => {
    if (!(await item.isVisible())) await button.click({ timeout: 2000 });
    await expect(item).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  return item;
}

const pod = <T>(page: Page, f: (pod: any) => Promise<T>) => page.evaluate(async (source) => {
  const p = await (globalThis as unknown as { __WEBDSH__: { pod: Promise<any> } }).__WEBDSH__.pod;
  return (0, eval)(source)(p);
}, f.toString()) as Promise<T>;

/**
 * Boots the page without a key, imports a workspace (demo) from a ZIP file with the workspace list's Import, and starts
 * a Session in it (its turn fails without a key, but the Session and its header are there).
 */
async function importDemo(page: Page) {
  await page.goto("./");
  await page.addLocatorHandler(page.getByRole("dialog").getByRole("button", { name: "Continue", exact: true }), (b) => b.click());
  // The first-run dialog (no key yet) closed first: it opens a while after the boot, and would close the menu below.
  const firstRun = page.getByRole("dialog", { name: "Add an API key to get started" });
  await expect(firstRun).toBeVisible({ timeout: 150_000 });
  await firstRun.getByRole("button", { name: "Configure later", exact: true }).click();
  await expect(firstRun).toHaveCount(0);
  const importButton = page.getByRole("button", { name: "Import a workspace" });
  const fromZip = await menuItem(page, importButton, "From a ZIP file…");
  await pick(page, () => fromZip.click(), [{
    name: "demo.zip", mimeType: "application/zip",
    buffer: storedZip({ "demo/hello.txt": "hello\n", "demo/src/a.txt": "a\n", "__MACOSX/demo/._hello.txt": "fork" }),
  }]);
  // (the workspace's row; its name takes its action buttons' while it is hovered)
  await expect(page.getByRole("tree", { name: "Sessions" }).getByText("demo", { exact: true })).toBeVisible();
  expect(await pod(page, (p) => p.fs.readFile("/workspace/demo/hello.txt", "utf8"))).toBe("hello\n");
  expect(await pod(page, (p) => p.fs.readdir("/workspace").then((e: { name: string }[]) => e.map((x) => x.name)))).not.toContain("__MACOSX");
  const composer = page.getByRole("textbox", { name: /Describe what you want to build/ });
  const send = page.getByRole("button", { name: "Send message" });
  // (typed again where the composer lost what was typed: it renders again as the new workspace's Session settles)
  await expect(async () => {
    if (!(await send.isEnabled())) {
      await composer.click({ timeout: 2000 });
      await composer.pressSequentially("hello", { timeout: 2000 });
    }
    await expect(send).toBeEnabled({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await send.click();
}

test("import, upload and a folder's download: the workspace list, the files page and its tree", async ({ page }) => {
  // (no save dialog: the browser's download, as in Firefox and Safari)
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await importDemo(page);
  await page.getByRole("button", { name: "Open right sidebar" }).click();
  await page.getByText("Workspace files").click();
  const tree = page.getByRole("button", { name: "src", exact: true });
  await expect(tree).toBeVisible();

  // Upload into the folder the tree shows: a taken name is written as name-2.
  const uploadFiles = await menuItem(page, page.getByRole("button", { name: "Upload", exact: true }), "Upload files…");
  await pick(page, () => uploadFiles.click(), [{ name: "hello.txt", mimeType: "text/plain", buffer: Buffer.from("again\n") }]);
  await expect.poll(() => pod(page, (p) => p.fs.readFile("/workspace/demo/hello-2.txt", "utf8").catch(() => ""))).toBe("again\n");
  expect(await pod(page, (p) => p.fs.readFile("/workspace/demo/hello.txt", "utf8"))).toBe("hello\n");

  // A folder row's menu: Download as ZIP.
  await tree.click({ button: "right" });
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download as ZIP" }).click();
  const zip = readFileSync(await (await download).path());
  expect((await download).suggestedFilename()).toBe("src.zip");
  expect(zipNames(zip)).toEqual(["a.txt"]);
  unzipTest(zip);
});

test("export: the Session's workspace as a ZIP file, written into the save dialog's file as it is made", async ({ page }) => {
  // The File System Access save dialog, stood in for: what the archive writes is kept for the test.
  await page.addInitScript(() => {
    const saved = { name: "", chunks: [] as number[][] };
    (window as unknown as { __saved: typeof saved }).__saved = saved;
    (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = async (options: { suggestedName: string }) => {
      saved.name = options.suggestedName;
      return { createWritable: async () => new WritableStream<Uint8Array>({ write(chunk) { saved.chunks.push([...chunk]); } }) };
    };
  });
  await importDemo(page);
  await page.getByRole("button", { name: "Export the workspace as ZIP" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __saved: { name: string } }).__saved.name)).toBe("demo.zip");
  await expect(page.getByText("Saved demo.zip")).toBeVisible();
  const zip = Buffer.from((await page.evaluate(() => (window as unknown as { __saved: { chunks: number[][] } }).__saved.chunks)).flat());
  expect(zipNames(zip)).toEqual(["hello.txt", "src/", "src/a.txt"]);
  unzipTest(zip);
});
