import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { hasDocumentIsolation, originsOf, pageCsp, pageKind } from "../src/worker.js";

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const OLD_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1";

const env = {
  EXEC_ORIGINS: "https://webpodexec.top https://exec.webpod.top",
  ASSETS: { fetch: async (req) => (new URL(req.url).pathname === "/index.html" ? new Response("<!doctype html>", { headers: { "Content-Type": "text/html", "Cache-Control": "no-cache" } }) : new Response("", { status: 404 })) },
};
const get = (path, headers = {}, method = "GET", host = "dsh.webpod.top") => worker.fetch(new Request("https://" + host + path, { method, headers }), env);

test("Document-Isolation-Policy: Chromium 137+ on desktop, by its client hints or its user agent", () => {
  const hints = (v, mobile = "?0") => new Headers({ "Sec-CH-UA": '"Chromium";v="' + v + '", "Google Chrome";v="' + v + '", "Not?A_Brand";v="99"', "Sec-CH-UA-Mobile": mobile, "User-Agent": CHROME });
  assert.equal(hasDocumentIsolation(hints(140)), true);
  assert.equal(hasDocumentIsolation(hints(137)), true);
  assert.equal(hasDocumentIsolation(hints(136)), false);
  assert.equal(hasDocumentIsolation(hints(140, "?1")), false);
  assert.equal(hasDocumentIsolation(new Headers({ "Sec-CH-UA": '"Not?A_Brand";v="99"', "User-Agent": CHROME })), false);
  assert.equal(hasDocumentIsolation(new Headers({ "User-Agent": CHROME })), true);
  for (const ua of [OLD_CHROME, ANDROID_CHROME, SAFARI, FIREFOX, IOS_CHROME, ""]) assert.equal(hasDocumentIsolation(new Headers({ "User-Agent": ua })), false, ua);
});

test("the page: isolated by Document-Isolation-Policy in Chromium 137+ on desktop (no COOP: WebCode's tab reaches its opener), by COOP and COEP elsewhere; not stored", async () => {
  for (const path of ["/", "/index.html"]) {
    const chrome = await get(path, { "User-Agent": CHROME });
    assert.equal(chrome.status, 200);
    assert.equal(await chrome.text(), "<!doctype html>");
    assert.equal(chrome.headers.get("Document-Isolation-Policy"), "isolate-and-require-corp");
    assert.equal(chrome.headers.get("Cross-Origin-Opener-Policy"), null);
    for (const ua of [SAFARI, FIREFOX, IOS_CHROME, OLD_CHROME, ANDROID_CHROME]) {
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
      assert.match(r.headers.get("Content-Security-Policy"), /connect-src 'self' https:\/\/api\.github\.com;/);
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

test("pageKind: a site's partition by its host, an embed by ?embed=1", () => {
  assert.equal(pageKind("https://dsh.webpod.top/"), "page");
  assert.equal(pageKind("https://dsh.webpod.top/?embed=0"), "page");
  assert.equal(pageKind("https://dsh.webpod.top/?embed=1&attach=1"), "embed");
  assert.equal(pageKind("https://0123456789abcdef-dsh.webpod.top/?attach=1"), "site");
  assert.equal(pageKind("https://0123456789ABCDEF-dsh-staging.webpod.top/"), "site");
  assert.equal(pageKind("http://0123456789abcdef.localhost:8788/"), "site");
  assert.equal(pageKind("https://0123456789abcde-dsh.webpod.top/"), "page");
  assert.equal(pageKind("https://0123456789abcdef.dsh.webpod.top/"), "page");
  assert.equal(pageKind("https://x0123456789abcdef-dsh.webpod.top/"), "page");
});

test("an embed: framed by any site, no COOP, a cross-origin resource under COEP", async () => {
  for (const ua of [CHROME, SAFARI, FIREFOX]) {
    const r = await get("/?embed=1", { "User-Agent": ua });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Cross-Origin-Opener-Policy"), null, ua);
    assert.equal(r.headers.get("Cross-Origin-Embedder-Policy"), "require-corp");
    assert.equal(r.headers.get("Cross-Origin-Resource-Policy"), "cross-origin");
    assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors \*/);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
  }
  assert.equal((await get("/?embed=1", { "User-Agent": CHROME })).headers.get("Document-Isolation-Policy"), "isolate-and-require-corp");
});

test("a tab of a site's partition: no COOP (it keeps its opener), never framed", async () => {
  for (const ua of [CHROME, SAFARI, FIREFOX]) {
    const r = await get("/?attach=1", { "User-Agent": ua }, "GET", "0123456789abcdef-dsh.webpod.top");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Cross-Origin-Opener-Policy"), null, ua);
    assert.equal(r.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  }
});
