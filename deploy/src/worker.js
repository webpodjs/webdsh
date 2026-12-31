// WebDSH's site's Worker (README.md). The page's files are static assets, answered before this Worker runs with the
// headers of _headers; the Worker answers the page itself (/ and /index.html), whose isolation depends on the browser,
// the pod's CORS proxy under /_proxy (git's smart HTTP to github.com, gitlab.com and bitbucket.org), GitHub's device
// code flow under /_auth/github (the GitHub sign-in, packages/github), and 404 and 405 otherwise.
import { handleGitHubAuth } from "./auth.js";
import { handleCorsProxy } from "./proxy/cors-proxy.js";
import { gitRequests, hostsOf } from "./proxy/git.js";

/** The first Chromium with Document-Isolation-Policy (on desktop). */
const DIP_CHROMIUM = 137;

/**
 * Whether the browser isolates a frame by its Document-Isolation-Policy: Chromium (Chrome, Edge, Opera, Brave...) 137
 * or later on desktop, by its client hints (Sec-CH-UA's "Chromium" brand, Sec-CH-UA-Mobile) or else its user agent.
 * Not Chromium on Android (no Document-Isolation-Policy there yet), nor any browser on iOS and iPadOS (all WebKit).
 */
export function hasDocumentIsolation(headers) {
  const ua = headers.get("User-Agent") ?? "";
  if (/Android|iPhone|iPad|iPod|CriOS|EdgiOS/.test(ua) || headers.get("Sec-CH-UA-Mobile") === "?1") return false;
  const brands = headers.get("Sec-CH-UA");
  const major = brands ? /"Chromium";\s*v="(\d+)/.exec(brands)?.[1] : /(?:Chrome|Chromium)\/(\d+)\./.exec(ua)?.[1];
  return Number(major) >= DIP_CHROMIUM;
}

/**
 * The host of the sites' partitions of the deployment, with `{key}` for a site's key: `{key}-<HOST's first
 * label>.<PARTITION_DOMAIN>` (`{key}-dsh.webpodapps.top` for dsh.webpod.top), on another site than WebDSH's own
 * (docs/embedding.md); undefined without HOST or PARTITION_DOMAIN.
 */
export function partitionHost(host, domain) {
  if (!host || !domain) return undefined;
  return "{key}-" + host.toLowerCase().split(".")[0] + "." + domain.toLowerCase();
}

/**
 * Whether `hostname` is a host of a site's partition of WebDSH: the deployment's partitionHost with a site's key,
 * or `<key>.localhost` (wrangler dev).
 */
export function isPartitionHost(hostname, host, domain) {
  const h = hostname.toLowerCase();
  if (!/^[0-9a-f]{16}[.-]/.test(h)) return false;
  const rest = h.slice(16);
  const template = partitionHost(host, domain);
  return rest === ".localhost" || (!!template && rest === template.slice("{key}".length));
}

/**
 * Where the deployment's sites' partitions are (`/_partitions`, for the SDK): an origin with `{key}`; on a loopback
 * name (wrangler dev), `<key>.localhost` on its port. Any page may ask (CORS).
 */
export function partitionsAnswer(req, host, domain) {
  const url = new URL(req.url);
  const template = partitionHost(host, domain);
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const partitions = template ? "https://" + template : loopback ? url.protocol + "//{key}.localhost" + (url.port ? ":" + url.port : "") : undefined;
  const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff" };
  return partitions ? new Response(JSON.stringify({ version: 1, partitions }) + "\n", { headers }) : new Response(JSON.stringify({ version: 1 }) + "\n", { status: 404, headers });
}

/**
 * Whether the Worker answers `hostname`: the deployment's host (HOST), its partitions, workers.dev and loopback
 * names. A host the wildcard route of the partitions brings that is none of them (not a key's) is 404, all of its
 * paths. Without HOST (the top level, wrangler dev): any.
 */
export function isServedHost(hostname, host, domain) {
  if (!host) return true;
  const h = hostname.toLowerCase();
  return h === host.toLowerCase() || isPartitionHost(h, host, domain) || h.endsWith(".workers.dev") || h === "localhost" || h === "127.0.0.1";
}

/**
 * How the page is asked for: WebDSH's own page; on a host of a site's partition, `embed` (`?embed=1`, asked for as
 * an iframe: `Sec-Fetch-Dest: iframe`) or `site` (anything else: a tab of it, on that site's pod; a top-level
 * `?embed=1` too, and a request that does not say where it goes). WebDSH's own host is never framed: its storage is
 * the user's own.
 */
export function pageKind(url, host, dest, domain) {
  const u = new URL(url);
  if (!isPartitionHost(u.hostname, host, domain)) return "page";
  return u.searchParams.get("embed") === "1" && dest === "iframe" ? "embed" : "site";
}

/** The previews' origins (`pod.net.expose`: the SDK's preview relay, a random host of its own for each page). */
const PREVIEWS = "https://*.webpodsandbox.top";

/**
 * What every response on a host of a site's partition has but the embed's page (`pageHeaders`): no frames but
 * previews, no plugins. A second line: the partitions are on another site than WebDSH's own (PARTITION_DOMAIN), but
 * all sites' tabs are pages of that one site, where a frame of the execution origin would be in one storage partition
 * for all of them; a script in one can open any URL of its origin. A preview's host is random, the tab's own.
 * (Not exported: a Worker's module exports nothing but handlers and functions.)
 */
const PARTITION_CSP = `frame-src ${PREVIEWS}; object-src 'none'`;

/**
 * The page's Content Security Policy: its scripts and styles are its own (the web frontend's, the Host's plugin
 * bundles through the carrier) and the inline ones the Host's index injections add, and the web frontend compiles
 * code (eval: 'unsafe-eval'); its requests are its own (the Host's go through the pod, in its execution origin), and
 * GitHub's REST API (the GitHub plugin's repository list, read with the account's token); its
 * frames are the execution
 * origins (`origins`: EXEC_ORIGINS) and the previews; no site frames it, but any site frames an embed (`framed`).
 * Previews only (`executionOrigins` false) in a tab of a site's partition, a second line to the partitions' own site:
 * all sites' tabs are pages of that site, where a frame of the execution origin would be in one storage partition for
 * all of them; and the tab needs none (it boots no pod: it attaches to the site's). A preview's host is random, of the
 * tab's own exposure (its id kept in the tab's storage): no other site's tab frames it.
 */
export function pageCsp(origins, framed = false, executionOrigins = true) {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.github.com",
    "worker-src 'self' blob:",
    `frame-src ${[...(executionOrigins ? origins : []), PREVIEWS].join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    framed ? "frame-ancestors *" : "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * The page's headers. Its pods run in the execution origin's frame, which must be cross-origin isolated: Chromium
 * 137+ on desktop isolates it under any page (its Document-Isolation-Policy); other browsers only under an isolated
 * page (COOP and COEP). There the page gets Document-Isolation-Policy, not COOP: "Open a copy in WebCode" hands files to
 * WebCode's tab, which must reach its opener (packages/open-in-webcode). Elsewhere it clones the folder's remote.
 * Not stored: WebKit then keeps no page in its back-forward cache, frozen with its pod open.
 *
 * An embed (`kind` "embed") is framed by any site, in pages that may be cross-origin isolated themselves (where its
 * pod needs that, outside Chromium): no COOP (a frame has none), and a resource such a page may load
 * (`Cross-Origin-Resource-Policy: cross-origin`, with COEP). A tab of a site's partition ("site") attaches to its
 * opener's pod, which it must keep reaching: no COOP either; it boots no pod and needs no isolation.
 */
export function pageHeaders(req, origins, kind = "page") {
  const dip = hasDocumentIsolation(req.headers);
  return {
    ...(dip ? { "Document-Isolation-Policy": "isolate-and-require-corp" } : kind === "page" ? { "Cross-Origin-Opener-Policy": "same-origin" } : {}),
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": kind === "embed" ? "cross-origin" : "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": pageCsp(origins, kind === "embed", kind !== "site"),
    // (a site's partition: its own storage only, never another's through the Storage Access API)
    ...(kind === "page" ? {} : { "Permissions-Policy": "storage-access=()" }),
    "Cache-Control": "no-store",
    Vary: "Sec-CH-UA, Sec-CH-UA-Mobile, User-Agent, Sec-Fetch-Dest",
  };
}

/** EXEC_ORIGINS: origins separated by spaces or commas. */
export const originsOf = (value) => (value ?? "").split(/[\s,]+/).filter(Boolean);

// (its errors, 404s too, are no documents that could run anything: nosniff, and no content allowed)
const PLAIN = { "Content-Type": "text/plain", "Cache-Control": "no-cache", "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };

/** `response` with `csp` added to its Content-Security-Policy (a policy more: each one applies). */
function withCsp(response, csp) {
  const headers = new Headers(response.headers);
  headers.append("Content-Security-Policy", csp);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(req, env) {
    const response = await answer(req, env);
    // (on a site's partition, every response the Worker makes frames previews only, but the embed's page: it has its own)
    const url = new URL(req.url);
    if (!isPartitionHost(url.hostname, env?.HOST, env?.PARTITION_DOMAIN)) return response;
    const embedPage = response.ok && (url.pathname === "/" || url.pathname === "/index.html") && pageKind(req.url, env?.HOST, req.headers.get("Sec-Fetch-Dest"), env?.PARTITION_DOMAIN) === "embed";
    return embedPage ? response : withCsp(response, PARTITION_CSP);
  },
};

async function answer(req, env) {
  if (!isServedHost(new URL(req.url).hostname, env?.HOST, env?.PARTITION_DOMAIN)) return new Response("not found\n", { status: 404, headers: PLAIN });
  // (the proxy answers the execution origins, where the pod's net Workers make its requests)
  const proxy = await handleCorsProxy(req, { kinds: [gitRequests(hostsOf(env?.PROXY_GIT_HOSTS))], origins: originsOf(env?.EXEC_ORIGINS) });
  if (proxy) return proxy;
  const auth = await handleGitHubAuth(req, { clientId: env?.GITHUB_CLIENT_ID || undefined });
  if (auth) return auth;
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed\n", { status: 405, headers: { Allow: "GET, HEAD", ...PLAIN } });
  const { pathname } = new URL(req.url);
  if (pathname === "/_partitions") return partitionsAnswer(req, env?.HOST, env?.PARTITION_DOMAIN);
  if ((pathname === "/" || pathname === "/index.html") && env?.ASSETS) {
    const page = await env.ASSETS.fetch(new Request(new URL("/index.html", req.url), { method: req.method, headers: req.headers }));
    if (page.ok) {
      const headers = new Headers(page.headers);
      for (const [k, v] of Object.entries(pageHeaders(req, originsOf(env.EXEC_ORIGINS), pageKind(req.url, env.HOST, req.headers.get("Sec-Fetch-Dest"), env.PARTITION_DOMAIN)))) headers.set(k, v);
      return new Response(page.body, { status: page.status, headers });
    }
  }
  return new Response("not found\n", { status: 404, headers: PLAIN });
}
