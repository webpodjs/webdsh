import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isHostPath } from "./src/routes.ts";

test("the Host's paths", () => {
	for (const p of ["/api/remote.mux", "/api/session/uploadFileBinary", "/plugins/??a/client.js,b/client.js&rev=1", "/connect", "/open-in-app/apps", "/inspector/devtools"]) assert.equal(isHostPath(p), true, p);
	for (const p of ["/", "/index.html", "/assets/index-abc.js", "/apis", "/dsh/dsh-tree.json", "/webdsh-sw.js", "/webpod/v0.8.2/sdk/x.js"]) assert.equal(isHostPath(p), false, p);
});

test("the service worker tests the same paths", () => {
	const sw = readFileSync(new URL("public/webdsh-sw.js", import.meta.url), "utf8");
	const re = /const HOST_PATH = (\/.*\/);/.exec(sw)?.[1];
	const page = /return (\/.*\/)\.test\(pathname\)/.exec(readFileSync(new URL("src/routes.ts", import.meta.url), "utf8"))?.[1];
	assert.ok(re && page);
	assert.equal(re, page);
});
