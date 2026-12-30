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
 * The page's Content Security Policy: its scripts and styles are its own (the web frontend's, the Host's plugin
 * bundles through the carrier) and the inline ones the Host's index injections add, and the web frontend compiles
 * code (eval: 'unsafe-eval'); its requests are its own (the Host's go through the pod, in its execution origin), and
 * GitHub's REST API (the GitHub plugin's repository list, read with the account's token); its
 * frames are the execution
 * origins (`origins`: EXEC_ORIGINS) and the previews; no site frames it.
 */
export function pageCsp(origins) {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.github.com",
    "worker-src 'self' blob:",
    `frame-src ${[...origins, "https://*.webpodsandbox.top"].join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * The page's headers. Its pods run in the execution origin's frame, which must be cross-origin isolated: Chromium
 * 137+ on desktop isolates it under any page (its Document-Isolation-Policy); other browsers only under an isolated
 * page (COOP and COEP). There the page gets Document-Isolation-Policy, not COOP: "Open a copy in WebCode" hands files to
 * WebCode's tab, which must reach its opener (packages/open-in-webcode). Elsewhere it clones the folder's remote.
 * Not stored: WebKit then keeps no page in its back-forward cache, frozen with its pod open.
 */
export function pageHeaders(req, origins) {
  const dip = hasDocumentIsolation(req.headers);
  return {
    ...(dip ? { "Document-Isolation-Policy": "isolate-and-require-corp" } : { "Cross-Origin-Opener-Policy": "same-origin" }),
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": pageCsp(origins),
    "Cache-Control": "no-store",
    Vary: "Sec-CH-UA, Sec-CH-UA-Mobile, User-Agent",
  };
}

/** EXEC_ORIGINS: origins separated by spaces or commas. */
export const originsOf = (value) => (value ?? "").split(/[\s,]+/).filter(Boolean);

const PLAIN = { "Content-Type": "text/plain", "Cache-Control": "no-cache", "Cross-Origin-Resource-Policy": "same-origin" };

export default {
  async fetch(req, env) {
    // (the proxy answers the execution origins, where the pod's net Workers make its requests)
    const proxy = await handleCorsProxy(req, { kinds: [gitRequests(hostsOf(env?.PROXY_GIT_HOSTS))], origins: originsOf(env?.EXEC_ORIGINS) });
    if (proxy) return proxy;
    const auth = await handleGitHubAuth(req, { clientId: env?.GITHUB_CLIENT_ID || undefined });
    if (auth) return auth;
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed\n", { status: 405, headers: { Allow: "GET, HEAD", ...PLAIN } });
    const { pathname } = new URL(req.url);
    if ((pathname === "/" || pathname === "/index.html") && env?.ASSETS) {
      const page = await env.ASSETS.fetch(new Request(new URL("/index.html", req.url), { method: req.method, headers: req.headers }));
      if (page.ok) {
        const headers = new Headers(page.headers);
        for (const [k, v] of Object.entries(pageHeaders(req, originsOf(env.EXEC_ORIGINS)))) headers.set(k, v);
        return new Response(page.body, { status: page.status, headers });
      }
    }
    return new Response("not found\n", { status: 404, headers: PLAIN });
  },
};
