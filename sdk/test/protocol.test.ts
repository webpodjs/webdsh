import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { embedUrl, podOptions, WEBDSH_ALLOW } from "../src/index.ts";
import { EmbedError, parseGitHubSession, partitionKey, partitionOrigin } from "../src/protocol.ts";

test("partitionKey: the first 16 hex digits of the origin's SHA-256", async () => {
	for (const origin of ["https://app.example", "http://localhost:5173", "https://xn--fsqu00a.example"]) {
		assert.equal(await partitionKey(origin), createHash("sha256").update(origin, "utf8").digest("hex").slice(0, 16));
	}
	assert.notEqual(await partitionKey("https://a.example"), await partitionKey("https://b.example"));
	// (the vectors WebCode's SDK has: both name a site's partition alike)
	assert.equal(await partitionKey("https://example.com"), "100680ad546ce6a5");
	assert.equal(await partitionKey("https://dsh.webpod.top"), "7f4519553cc7f451");
	assert.equal(await partitionKey("http://localhost:8090"), "0bf46daa8c98182d");
	assert.equal(await partitionKey("http://localhost:8090/path?q"), "0bf46daa8c98182d");
	assert.match(await partitionKey(""), /^[0-9a-f]{16}$/);
});

test("partitionOrigin: <key>-<host>, <key>.localhost on a loopback name; same scheme and port", () => {
	assert.equal(partitionOrigin("https://dsh.webpod.top", "0123456789abcdef"), "https://0123456789abcdef-dsh.webpod.top");
	assert.equal(partitionOrigin("https://dsh-staging.webpod.top/", "0123456789abcdef"), "https://0123456789abcdef-dsh-staging.webpod.top");
	assert.equal(partitionOrigin("http://localhost:8090/", "0123456789abcdef"), "http://0123456789abcdef.localhost:8090");
	assert.equal(partitionOrigin("http://app.localhost:8090/", "0123456789abcdef"), "http://0123456789abcdef.localhost:8090");
	for (const o of ["http://127.0.0.1:8090", "http://[::1]:8090", "http://intranet"]) assert.throws(() => partitionOrigin(o, "0123456789abcdef"), EmbedError, o);
	assert.throws(() => partitionOrigin("https://dsh.webpod.top", "nope"), EmbedError);
	assert.throws(() => partitionOrigin("https://dsh.webpod.top", "0123456789ABCDEF"), EmbedError);
});

test("parseGitHubSession: a session, null, undefined; anything else EINVAL", () => {
	const session = { accessToken: "gho_abc", scopes: ["repo"], account: { id: 42, label: "octocat" } };
	assert.deepEqual(parseGitHubSession(session), { accessToken: "gho_abc", scopes: ["repo"], account: { id: "42", label: "octocat" } });
	assert.equal(parseGitHubSession(null), null);
	assert.equal(parseGitHubSession(undefined), undefined);
	const bad = [
		"token", 1, {}, { ...session, accessToken: "" }, { ...session, accessToken: "a b" }, { ...session, accessToken: "x".repeat(4097) },
		{ ...session, scopes: "repo" }, { ...session, scopes: [1] }, { ...session, scopes: Array(33).fill("repo") },
		{ ...session, account: { id: "octocat", label: "octocat" } }, { ...session, account: { id: 1, label: "" } }, { ...session, account: null },
	];
	for (const v of bad) assert.throws(() => parseGitHubSession(v), (e: EmbedError) => e.code === "EINVAL", JSON.stringify(v));
});

test("embedUrl: this site's partition, ?embed=1, with attach=1 for a pod of the page's, pod= for one of WebDSH's own", async () => {
	const g = globalThis as { location?: unknown };
	g.location = { origin: "https://example.com" };
	try {
		assert.equal(await embedUrl(), "https://100680ad546ce6a5-dsh.webpod.top/?embed=1&provision=1");
		assert.equal(await embedUrl({ origin: "http://localhost:8090", pod: { share: () => { throw new Error(); } } }), "http://100680ad546ce6a5.localhost:8090/?embed=1&attach=1");
		assert.equal(await embedUrl({ pod: "docs" }), "https://100680ad546ce6a5-dsh.webpod.top/?embed=1&provision=1&pod=docs");
	} finally {
		delete g.location;
	}
});

test("podOptions and WEBDSH_ALLOW", () => {
	const o = podOptions({ origin: "https://dsh-staging.webpod.top/x" });
	assert.equal(o.network.corsProxy, "https://dsh-staging.webpod.top/_proxy");
	assert.deepEqual(o.network.routes.map((r) => r.host), ["github.com", "gitlab.com", "bitbucket.org"]);
	assert.deepEqual({ hostExec: o.hostExec, waitFor: o.waitFor }, { hostExec: { node: true }, waitFor: "host" });
	// (Linux is the page's to give: a pod without an engine cannot be on-demand)
	assert.equal("guest" in o, false);
	assert.deepEqual(WEBDSH_ALLOW, { fs: true, spawn: true, net: true, hostExec: true, attachGuest: true });
	assert.ok(Object.isFrozen(WEBDSH_ALLOW));
});
