import assert from "node:assert/strict";
import { test } from "node:test";
import { networkOptions } from "./src/network.ts";

const SITE = { protocol: "https:", hostname: "dsh.example", port: "", origin: "https://dsh.example" };
const DEV = { protocol: "http:", hostname: "127.0.0.1", port: "8090", origin: "http://127.0.0.1:8090" };
const GIT = ["github.com", "gitlab.com", "bitbucket.org"].map((host) => ({ host, via: "cors-proxy" }));

test("the site's own origin over HTTPS (its /_auth/github), and git's hosts through its /_proxy", () => {
  assert.deepEqual(networkOptions(SITE, {}), { network: { corsProxy: "https://dsh.example/_proxy", routes: [{ host: "dsh.example", ports: 443, protocol: "tls", via: "fetch" }, ...GIT] } });
  assert.deepEqual(networkOptions({ ...SITE, port: "8443", origin: "https://dsh.example:8443" }, {}).network?.routes[0], { host: "dsh.example", ports: 8443, protocol: "tls", via: "fetch" });
});

test("a page over HTTP: not its origin (the sign-in uses the deployed site's); another proxy, other hosts, or none", () => {
  assert.deepEqual(networkOptions(DEV, {}), { network: { corsProxy: "http://127.0.0.1:8090/_proxy", routes: GIT } });
  assert.deepEqual(networkOptions(DEV, { VITE_WEBDSH_PROXY: "https://p.example/_proxy", VITE_WEBDSH_PROXY_GIT_HOSTS: " git.example ,*.forge.example" }), { network: { corsProxy: "https://p.example/_proxy", routes: [{ host: "git.example", via: "cors-proxy" }, { host: "*.forge.example", via: "cors-proxy" }] } });
  assert.deepEqual(networkOptions(DEV, { VITE_WEBDSH_PROXY: "off" }), {});
  assert.deepEqual(networkOptions(SITE, { VITE_WEBDSH_PROXY: "off" }), { network: { routes: [{ host: "dsh.example", ports: 443, protocol: "tls", via: "fetch" }] } });
});
