// End-to-end tests of the page in a browser (e2e/): the dev server, on the WebPod the page has (the release
// webpod.json pins, or one built from source: scripts/link-webpod.mjs), or a deployment (WEBDSH_URL). README,
// "End-to-end tests".
import { defineConfig, devices } from "@playwright/test";

const PORT = 8090;
/** A deployment to test instead of the dev server, as https://dsh-staging.webpod.top/. */
const DEPLOYED = process.env.WEBDSH_URL;
const viewport = { width: 1400, height: 900 };

export default defineConfig({
  testDir: "e2e",
  // (a deployment has its Host tree and WebPod's assets)
  globalSetup: DEPLOYED ? undefined : "./e2e/global-setup.ts",
  // (one pod per page, and the Host's start is the most of each test: one at a time)
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: DEPLOYED ? new URL("./", DEPLOYED).href : "http://127.0.0.1:" + PORT + "/",
    actionTimeout: 30_000,
    // (behind a TLS-inspecting egress gateway, whose certificates the browser does not trust)
    ignoreHTTPSErrors: process.env.PW_IGNORE_HTTPS_ERRORS === "1",
    // (none with an API key: a trace keeps what each action typed)
    trace: process.env.DEEPSEEK_API_KEY ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    viewport,
  },
  projects: [
    // (Chromium itself, as desktop users have it, not its headless shell: a deployment isolates the page with
    // Document-Isolation-Policy on desktop Chromium)
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium", viewport } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport } },
  ],
  webServer: DEPLOYED ? undefined : {
    command: "npx vite --host 127.0.0.1 --port " + PORT + " --strictPort",
    url: "http://127.0.0.1:" + PORT + "/",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
