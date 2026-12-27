// PoC only: a reverse proxy in front of `dsh web` for WebPod's preview origins, which cannot carry dsh web's
// sign-in cookie (a service worker's responses set no cookies, and pod.fetch hides Set-Cookie). It signs in once with
// the launch URL's token, keeps the cookie, and forwards every request and WebSocket upgrade with that cookie and
// dsh web's own Host and Origin.
//   node auth-proxy.mjs <dsh web launch URL> <listen port>
import http from "node:http";
import net from "node:net";

const [launch, port] = [new URL(process.argv[2]), Number(process.argv[3])];
const target = { host: launch.hostname, port: Number(launch.port) };
const authority = launch.host, origin = launch.origin;

const cookie = await new Promise((resolve, reject) => {
  http.get(launch, (res) => {
    res.resume();
    const c = res.headers["set-cookie"]?.[0]?.split(";")[0];
    c ? resolve(c) : reject(new Error("no cookie: HTTP " + res.statusCode));
  }).on("error", reject);
});
const headersOf = (h) => {
  const out = { ...h, host: authority, cookie };
  if (out.origin) out.origin = origin;
  if (out.referer) out.referer = origin + "/";
  return out;
};
const server = http.createServer((req, res) => {
  const up = http.request({ ...target, method: req.method, path: req.url, headers: headersOf(req.headers) }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
});
server.on("upgrade", (req, socket, head) => {
  const up = net.connect(target, () => {
    const h = headersOf(req.headers);
    up.write(req.method + " " + req.url + " HTTP/1.1\r\n" + Object.entries(h).map(([k, v]) => k + ": " + v).join("\r\n") + "\r\n\r\n");
    if (head.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});
server.listen(port, "127.0.0.1", () => console.log("auth-proxy: " + port + " -> " + authority));
