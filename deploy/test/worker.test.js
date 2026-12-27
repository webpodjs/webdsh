import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { isChromium, originsOf, pageCsp } from "../src/worker.js";

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1";

const env = {
  EXEC_ORIGINS: "https://webpodexec.top https://exec.webpod.top",
  ASSETS: { fetch: async (req) => (new URL(req.url).pathname === "/index.html" ? new Response("<!doctype html>", { headers: { "Content-Type": "text/html", "Cache-Control": "no-cache" } }) : new Response("", { status: 404 })) },
};
const get = (path, headers = {}, method = "GET") => worker.fetch(new Request("https://dsh.webpod.top" + path, { method, headers }), env);

test("Chromium, by its client hints or its user agent; not a browser on iOS", () => {
  assert.equal(isChromium(new Headers({ "Sec-CH-UA": '"Chromium";v="140", "Google Chrome";v="140", "Not?A_Brand";v="99"' })), true);
  assert.equal(isChromium(new Headers({ "Sec-CH-UA": '"Not?A_Brand";v="99"', "User-Agent": CHROME })), false);
  assert.equal(isChromium(new Headers({ "User-Agent": CHROME })), true);
  for (const ua of [SAFARI, FIREFOX, IOS_CHROME, ""]) assert.equal(isChromium(new Headers({ "User-Agent": ua })), false, ua);
});

test("the page: isolated by Document-Isolation-Policy in Chromium (no COOP: WebCode's tab reaches its opener), by COOP and COEP elsewhere; not stored", async () => {
  for (const path of ["/", "/index.html"]) {
    const chrome = await get(path, { "User-Agent": CHROME });
    assert.equal(chrome.status, 200);
    assert.equal(await chrome.text(), "<!doctype html>");
    assert.equal(chrome.headers.get("Document-Isolation-Policy"), "isolate-and-require-corp");
    assert.equal(chrome.headers.get("Cross-Origin-Opener-Policy"), null);
    for (const ua of [SAFARI, FIREFOX, IOS_CHROME]) {
      const other = await get(path, { "User-Agent": ua });
      assert.equal(other.headers.get("Cross-Origin-Opener-Policy"), "same-origin", ua);
      assert.equal(other.headers.get("Document-Isolation-Policy"), null, ua);
    }
    for (const r of [chrome, await get(path, { "User-Agent": SAFARI })]) {
      assert.equal(r.headers.get("Cross-Origin-Embedder-Policy"), "require-corp");
      assert.equal(r.headers.get("Cache-Control"), "no-store");
      assert.equal(r.headers.get("Content-Type"), "text/html");
      assert.match(r.headers.get("Content-Security-Policy"), /frame-src https:\/\/webpodexec\.top https:\/\/exec\.webpod\.top https:\/\/\*\.webpodsandbox\.top;/);
      assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    }
  }
});

test("anything else: 404; methods other than GET and HEAD: 405", async () => {
  assert.equal((await get("/nothing")).status, 404);
  assert.equal((await get("/", {}, "HEAD")).status, 200);
  const post = await get("/", {}, "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("Allow"), "GET, HEAD");
});

test("EXEC_ORIGINS: spaces or commas", () => {
  assert.deepEqual(originsOf("https://a.example, https://b.example  https://c.example"), ["https://a.example", "https://b.example", "https://c.example"]);
  assert.deepEqual(originsOf(undefined), []);
  assert.match(pageCsp([]), /frame-src https:\/\/\*\.webpodsandbox\.top;/);
});
