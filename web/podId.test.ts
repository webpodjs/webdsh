import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultPodId } from "./src/podId.ts";

test("production's pod is webdsh; other deployments of webpod.top's site have their own", () => {
	assert.equal(defaultPodId("dsh.webpod.top"), "webdsh");
	assert.equal(defaultPodId("DSH.webpod.top."), "webdsh");
	assert.equal(defaultPodId("dsh-staging.webpod.top"), "webdsh-dsh-staging");
	assert.equal(defaultPodId("webdsh-staging.example.workers.dev"), "webdsh-webdsh-staging");
	assert.notEqual(defaultPodId("dsh-staging.webpod.top"), defaultPodId("dsh.webpod.top"));
});

test("locally: webdsh", () => {
	for (const h of ["localhost", "app.localhost", "127.0.0.1", "[::1]", "::1"]) assert.equal(defaultPodId(h), "webdsh", h);
});
