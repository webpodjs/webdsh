// End-to-end tests of the page in a browser (e2e/): the dev server, on the WebPod the page has (the release
// webpod.json pins, or one built from source: scripts/link-webpod.mjs). README, "End-to-end tests".
import { defineConfig, devices } from "@playwright/test";

const PORT = 8090;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // (one pod per page, and the Host's start is the most of each test: one at a time)
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:" + PORT + "/",
    actionTimeout: 30_000,
    // (behind a TLS-inspecting egress gateway, whose certificates the browser does not trust)
    ignoreHTTPSErrors: process.env.PW_IGNORE_HTTPS_ERRORS === "1",
    // (none with an API key: a trace keeps what each action typed)
    trace: process.env.DEEPSEEK_API_KEY ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1400, height: 900 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } } }],
  webServer: {
    command: "npx vite --host 127.0.0.1 --port " + PORT + " --strictPort",
    url: "http://127.0.0.1:" + PORT + "/",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
