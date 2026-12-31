// WebDSH's service worker: the page's requests for the Host's paths (src/routes.ts) go to the page that sent them (or,
// from a worker of it, to a window of this origin), which has them answered by the Host in its pod (src/carrier.ts),
// as the desktop app's protocol handler forwards them to its Host. Everything else goes to the network.
const HOST_PATH = /^\/(?:api|plugins|connect|open-in-app|inspector)(?:\/|$)/;
// A site's partition of WebDSH (<key>-<host>, <key>.localhost: src/embedMode.ts) runs on that site's pod, whose Host
// answers these paths: no document of theirs frames anything but previews (a frame of the execution origin in a tab
// of the partition, a page of the partitions' one site, would be in one storage partition for all sites' tabs), as the
// Worker says of its page.
const PARTITION = /^[0-9a-f]{16}[.-]/.test(self.location.hostname);
const PARTITION_CSP = "frame-src https://*.webpodsandbox.top; object-src 'none'";

/** A response this worker makes: on a partition's host, with PARTITION_CSP (whatever made it: the Host, or an error). */
function respond(body, init) {
  const headers = new Headers(init.headers);
  if (PARTITION) headers.append("Content-Security-Policy", PARTITION_CSP);
  return new Response(body, { ...init, headers });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// (a page that loaded past this worker, as a hard reload does, asks to be controlled: src/carrier.ts)
self.addEventListener("message", (event) => {
  if (event.data?.type === "webdsh-claim") event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !HOST_PATH.test(url.pathname)) return;
  event.respondWith(forward(event));
});

async function carrierClient(event) {
  const own = event.clientId ? await self.clients.get(event.clientId) : undefined;
  if (own && own.type === "window") return own;
  const windows = await self.clients.matchAll({ type: "window" });
  return windows[0];
}

async function forward(event) {
  const request = event.request;
  const client = await carrierClient(event);
  if (!client) return respond("no WebDSH page to reach the Host\n", { status: 503, headers: { "content-type": "text/plain" } });
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const headers = [];
  request.headers.forEach((value, name) => headers.push([name, value]));
  const channel = new MessageChannel();
  const port = channel.port1;
  return new Promise((resolve) => {
    let controller;
    const stream = new ReadableStream({
      start(c) { controller = c; },
      cancel() { port.postMessage({ t: "cancel" }); port.close(); },
    });
    request.signal?.addEventListener("abort", () => { port.postMessage({ t: "cancel" }); port.close(); });
    port.onmessage = ({ data: m }) => {
      if (m.t === "head") resolve(respond(m.nullBody ? null : stream, { status: m.status, statusText: m.statusText, headers: m.headers }));
      else if (m.t === "data") controller.enqueue(new Uint8Array(m.chunk));
      else if (m.t === "end") { controller.close(); port.close(); }
      else if (m.t === "error") {
        resolve(respond(m.message + "\n", { status: 502, headers: { "content-type": "text/plain" } }));
        try { controller.error(new Error(m.message)); } catch {}
        port.close();
      }
    };
    client.postMessage({ type: "webdsh-fetch", url: url(request), method: request.method, headers, body }, [channel.port2, ...(body ? [body] : [])]);
  });
}

function url(request) {
  const u = new URL(request.url);
  return u.pathname + u.search;
}
