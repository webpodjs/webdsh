// No document of a site's partition of WebDSH frames anything but previews, but the embed's page (deploy/src/worker.js,
// public/webdsh-sw.js, docs/embedding.md): a tab of a partition is a page of the partitions' one site, where a frame of
// WebPod's execution origin would be in one storage partition for all sites' tabs, and a script in it can open any URL
// of its origin. Each case opens a document of the partition and tries to frame the execution origin.
//
// - a top-level ?embed=1 (the embed's headers are an iframe's only), and a sign-in route's answer: with
//   WEBDSH_E2E_WORKER, the site's Worker as `wrangler dev` serves it (deploy/: build.sh, then
//   `npx wrangler dev --port 8788 --ip 127.0.0.1`; WEBDSH_E2E_WORKER=http://localhost:8788), or a deployment's
//   (WEBDSH_URL; its partitions are where its /_partitions says, <key>-dsh.webpodapps.top);
// - an answer of the service worker's own (no page to reach the Host: 503): there, or on the dev server.
import { expect, test, type Page } from "@playwright/test";

const DEPLOYED = process.env.WEBDSH_URL;
/** The site's Worker: a deployment's (WEBDSH_URL), or wrangler dev's. */
const WORKER = DEPLOYED ?? process.env.WEBDSH_E2E_WORKER;
const BASE = new URL(WORKER ?? "http://localhost:8090");
const KEY = "0123456789abcdef";
/** The partition's origin: as the deployment, or wrangler dev, says (its /_partitions); else <key>.localhost on the dev server's port. */
let PARTITION = BASE.protocol + "//" + KEY + ".localhost:" + BASE.port;
test.beforeAll(async () => {
  if (!WORKER) return;
  const { partitions } = (await (await fetch(new URL("/_partitions", WORKER))).json()) as { partitions: string };
  PARTITION = new URL(partitions.replace("{key}", KEY)).origin;
});

test.use({ channel: "chromium", ...(DEPLOYED ? {} : { launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"] } }) });
test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

/** Whether the document refuses to frame WebPod's execution origin (its frame-src). */
function framesExecutionOrigin(page: Page) {
  return page.evaluate(() => new Promise<string>((resolve) => {
    addEventListener("securitypolicyviolation", (e) => resolve("refused: " + (e as SecurityPolicyViolationEvent).effectiveDirective), { once: true });
    const iframe = document.createElement("iframe");
    iframe.src = "https://webpodexec.top/";
    iframe.onload = () => setTimeout(() => resolve("loaded"), 500);
    iframe.onerror = () => resolve("error");
    document.body.append(iframe);
    setTimeout(() => resolve("nothing"), 5000);
  }));
}

test("a top-level ?embed=1 that a tab opens is a tab: it frames no execution origin", async ({ page, context }) => {
  test.skip(!WORKER, "WEBDSH_E2E_WORKER (wrangler dev)");
  await page.goto(PARTITION + "/?attach=1");
  const popup = context.waitForEvent("page");
  await page.evaluate(() => void window.open("/?embed=1&provision=1"));
  const opened = await popup;
  await opened.waitForLoadState("domcontentloaded");
  expect(await framesExecutionOrigin(opened)).toMatch(/^refused: (frame-src|default-src)$/);
});

test("the sign-in route's answer, opened in a tab of the partition: it frames no execution origin", async ({ page }) => {
  test.skip(!WORKER, "WEBDSH_E2E_WORKER (wrangler dev)");
  const r = await page.goto(PARTITION + "/_auth/github/login/device/code");
  expect(r?.status()).toBe(405);
  expect(await framesExecutionOrigin(page)).toMatch(/^refused: (frame-src|default-src)$/);
});

test("the service worker's own answer (no page to reach the Host): it frames previews only", async ({ context }) => {
  const first = await context.newPage();
  await first.goto(PARTITION + "/?attach=1");
  await first.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await first.close();
  const page = await context.newPage();
  const r = await page.goto(PARTITION + "/api/webdsh-no-page");
  expect(r?.fromServiceWorker()).toBe(true);
  expect(r?.status()).toBe(503);
  expect(r?.headers()["content-security-policy"]).toContain("frame-src https://*.webpodsandbox.top;");
  expect(await framesExecutionOrigin(page)).toBe("refused: frame-src");
});
