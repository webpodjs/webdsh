import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { hasDocumentIsolation, isPartitionHost, originsOf, pageCsp, pageKind, partitionHost } from "../src/worker.js";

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
  // (no document that could run anything)
  assert.equal((await get("/nothing")).headers.get("Content-Security-Policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal((await get("/nothing")).headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal((await get("/", {}, "HEAD")).status, 200);
  const post = await get("/", {}, "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("Allow"), "GET, HEAD");
});

test("EXEC_ORIGINS: spaces or commas", () => {
  assert.deepEqual(originsOf("https://a.example, https://b.example  https://c.example"), ["https://a.example", "https://b.example", "https://c.example"]);
  assert.deepEqual(originsOf(undefined), []);
  assert.match(pageCsp([]), /frame-src https:\/\/\*\.webpodsandbox\.top;/);
  // (a tab of a site's partition: the previews, not the execution origins)
  assert.match(pageCsp(["https://webpodexec.top"], false, false), /frame-src https:\/\/\*\.webpodsandbox\.top;/);
  assert.doesNotMatch(pageCsp(["https://webpodexec.top"], false, false), /webpodexec/);
});

const HOST = "dsh.webpod.top";
const DOMAIN = "webpodapps.top";
const K = "0123456789abcdef";
/** A site's partition of the deployment: <key>-dsh.webpodapps.top. */
const P = K + "-dsh.webpodapps.top";
const partitionEnv = { ...env, HOST, PARTITION_DOMAIN: DOMAIN };
const at = (host, path, headers = {}, method = "GET") => worker.fetch(new Request("https://" + host + path, { method, headers }), partitionEnv);
const IFRAME = { "Sec-Fetch-Dest": "iframe" };

test("partitionHost, isPartitionHost and pageKind: <key>-<HOST's first label>.<PARTITION_DOMAIN>, <key>.localhost; ?embed=1 there is an embed, else a tab", () => {
  assert.equal(partitionHost(HOST, DOMAIN), "{key}-dsh.webpodapps.top");
  assert.equal(partitionHost("dsh-staging.webpod.top", DOMAIN), "{key}-dsh-staging.webpodapps.top");
  assert.equal(partitionHost(HOST, undefined), undefined);
  assert.equal(isPartitionHost(P, HOST, DOMAIN), true);
  assert.equal(isPartitionHost(K.toUpperCase() + "-dsh.webpodapps.top", HOST, DOMAIN), true);
  assert.equal(isPartitionHost(K + ".localhost", HOST, DOMAIN), true);
  for (const h of [HOST, K + "-dsh.webpod.top", K + "-dsh-staging.webpodapps.top", K + "-code.webpodapps.top", K + ".dsh.webpodapps.top", "x" + P, K.slice(1) + "-dsh.webpodapps.top", P + ".evil"]) assert.equal(isPartitionHost(h, HOST, DOMAIN), false, h);
  assert.equal(isPartitionHost(P, HOST, undefined), false);
  assert.equal(pageKind("https://dsh.webpod.top/", HOST, null, DOMAIN), "page");
  assert.equal(pageKind("https://dsh.webpod.top/?embed=1&attach=1", HOST, "iframe", DOMAIN), "page");
  assert.equal(pageKind("https://" + P + "/?embed=1&attach=1", HOST, "iframe", DOMAIN), "embed");
  // (an embed only as an iframe: a top-level ?embed=1, or a request that does not say, is a tab)
  assert.equal(pageKind("https://" + P + "/?embed=1&attach=1", HOST, "document", DOMAIN), "site");
  assert.equal(pageKind("https://" + P + "/?embed=1&attach=1", HOST, null, DOMAIN), "site");
  assert.equal(pageKind("https://" + P + "/?attach=1", HOST, null, DOMAIN), "site");
  assert.equal(pageKind("http://" + K + ".localhost:8788/?embed=1", undefined, "iframe"), "embed");
});

test("a host the partitions' wildcard brings that is no partition's: 404, its proxy and sign-in too", async () => {
  for (const host of ["evil-dsh.webpodapps.top", "0123456789abcdeg-dsh.webpodapps.top", K + "0-dsh.webpodapps.top", "x-y-dsh.webpodapps.top", K + "-dsh.webpod.top", K + "-dsh-staging.webpodapps.top"]) {
    for (const path of ["/", "/?embed=1", "/_auth/github/login/device/code", "/_proxy/v1/fetch"]) {
      assert.equal((await at(host, path, { "User-Agent": CHROME })).status, 404, host + path);
    }
  }
  assert.equal((await at(HOST, "/", { "User-Agent": CHROME })).status, 200);
  assert.equal((await at(P, "/?embed=1", { "User-Agent": CHROME, ...IFRAME })).status, 200);
  assert.equal((await at("webdsh-staging.example.workers.dev", "/", { "User-Agent": CHROME })).status, 200);
});

test("an embed, on a partition's host: framed by any site, no COOP, a cross-origin resource under COEP, no storage access", async () => {
  for (const ua of [CHROME, SAFARI, FIREFOX]) {
    const r = await at(P, "/?embed=1", { "User-Agent": ua, ...IFRAME });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Cross-Origin-Opener-Policy"), null, ua);
    assert.equal(r.headers.get("Cross-Origin-Embedder-Policy"), "require-corp");
    assert.equal(r.headers.get("Cross-Origin-Resource-Policy"), "cross-origin");
    assert.equal(r.headers.get("Permissions-Policy"), "storage-access=()");
    assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors \*/);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
  }
  assert.equal((await at(P, "/?embed=1", { "User-Agent": CHROME, ...IFRAME })).headers.get("Document-Isolation-Policy"), "isolate-and-require-corp");
  assert.doesNotMatch((await at(P, "/?embed=1", { "User-Agent": CHROME, ...IFRAME })).headers.get("Content-Security-Policy"), /frame-src 'none'/);
  // WebDSH's own host: never framed, ?embed=1 or not.
  const own = await at(HOST, "/?embed=1", { "User-Agent": CHROME });
  assert.match(own.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.equal(own.headers.get("Permissions-Policy"), null);
});

test("a tab of a site's partition: no COOP (it keeps its opener), never framed", async () => {
  for (const ua of [CHROME, SAFARI, FIREFOX]) {
    const r = await at(P, "/?attach=1", { "User-Agent": ua });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Cross-Origin-Opener-Policy"), null, ua);
    assert.equal(r.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    assert.equal(r.headers.get("Permissions-Policy"), "storage-access=()");
    assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    // (previews only: not the execution origins, whose storage there would be one for all sites' tabs)
    for (const policy of r.headers.get("Content-Security-Policy").split(",")) assert.match(policy, /frame-src https:\/\/\*\.webpodsandbox\.top;/, policy);
    assert.doesNotMatch(r.headers.get("Content-Security-Policy"), /webpodexec/);
  }
  assert.match((await at(P, "/?embed=1", { "User-Agent": CHROME, ...IFRAME })).headers.get("Content-Security-Policy"), /frame-src https:\/\/webpodexec\.top/);
});

test("on a site's partition, every response but the embed's page frames previews only: a top-level ?embed=1, sign-in, the proxy, errors", async () => {
  const partition = P;
  const framesPreviewsOnly = (r) => r.headers.get("Content-Security-Policy").split(",").some((p) => /frame-src https:\/\/\*\.webpodsandbox\.top;/.test(p));
  for (const [path, headers, method] of [
    ["/?embed=1", { "User-Agent": CHROME, "Sec-Fetch-Dest": "document" }],
    ["/?embed=1&attach=1", { "User-Agent": CHROME }],
    ["/index.html?embed=1", { "User-Agent": FIREFOX, "Sec-Fetch-Dest": "document" }],
    ["/_auth/github/login/device/code", {}, "POST"],
    ["/_auth/github/login/device/code", {}, "GET"],
    ["/_proxy/v1/fetch", { Origin: "https://evil.example" }, "POST"],
    ["/nothing", {}],
    ["/", {}, "POST"],
  ]) {
    const r = await at(partition, path, headers, method);
    assert.ok(r.headers.get("Content-Security-Policy"), path);
    assert.ok(framesPreviewsOnly(r), path + " " + r.status + ": " + r.headers.get("Content-Security-Policy"));
    assert.doesNotMatch(r.headers.get("Content-Security-Policy"), /webpodexec|exec\.webpod/, path);
  }
  // WebDSH's own host: as before (its page frames the execution origins).
  assert.match((await at(HOST, "/", { "User-Agent": CHROME })).headers.get("Content-Security-Policy"), /frame-src https:\/\/webpodexec\.top/);
});

test("/_partitions: where the deployment's sites' partitions are, for any page", async () => {
  const r = await at(HOST, "/_partitions", { Origin: "https://app.example" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { version: 1, partitions: "https://{key}-dsh.webpodapps.top" });
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*");
  const staging = await worker.fetch(new Request("https://dsh-staging.webpod.top/_partitions"), { ...env, HOST: "dsh-staging.webpod.top", PARTITION_DOMAIN: DOMAIN });
  assert.equal((await staging.json()).partitions, "https://{key}-dsh-staging.webpodapps.top");
  // (wrangler dev: <key>.localhost on its port)
  const local = await worker.fetch(new Request("http://localhost:8788/_partitions"), env);
  assert.equal((await local.json()).partitions, "http://{key}.localhost:8788");
  assert.equal((await worker.fetch(new Request("https://webdsh-dev.example.workers.dev/_partitions"), env)).status, 404);
});
