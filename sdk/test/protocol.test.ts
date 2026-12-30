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

test("partitionOrigin: the deployment's template with the key; an origin, https or http on a loopback name", () => {
	assert.equal(partitionOrigin("https://{key}-dsh.webpodapps.top", "0123456789abcdef"), "https://0123456789abcdef-dsh.webpodapps.top");
	assert.equal(partitionOrigin("https://{key}-dsh-staging.webpodapps.top/", "0123456789abcdef"), "https://0123456789abcdef-dsh-staging.webpodapps.top");
	assert.equal(partitionOrigin("http://{key}.localhost:8090", "0123456789abcdef"), "http://0123456789abcdef.localhost:8090");
	for (const tpl of ["https://dsh.webpodapps.top", "http://{key}-dsh.webpodapps.top", "https://x{key}.webpodapps.top", "https://{key}-dsh.webpodapps.top/path", "https://{key}-dsh.webpodapps.top?q", "not a url {key}", "https://a.example/{key}"]) {
		assert.throws(() => partitionOrigin(tpl, "0123456789abcdef"), EmbedError, tpl);
	}
	assert.throws(() => partitionOrigin("https://{key}-dsh.webpodapps.top", "nope"), EmbedError);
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

test("embedUrl: this site's partition, where the deployment says (its /_partitions); ?embed=1, attach=1 for a pod of the page's, pod= for one of WebDSH's own", async () => {
	const g = globalThis as { location?: unknown; fetch: typeof fetch };
	const fetched: string[] = [];
	const realFetch = g.fetch;
	g.location = { origin: "https://example.com" };
	g.fetch = (async (url: URL) => {
		fetched.push(String(url));
		const template = url.host === "localhost:8090" ? "http://{key}.localhost:8090" : url.host === "old.example" ? undefined : "https://{key}-dsh.webpodapps.top";
		return template === undefined ? new Response("not found", { status: 404 }) : Response.json({ partitions: template });
	}) as typeof fetch;
	try {
		assert.equal(await embedUrl(), "https://100680ad546ce6a5-dsh.webpodapps.top/?embed=1&provision=1");
		assert.equal(await embedUrl({ origin: "http://localhost:8090", pod: { share: () => { throw new Error(); } } }), "http://100680ad546ce6a5.localhost:8090/?embed=1&attach=1");
		assert.equal(await embedUrl({ pod: "docs" }), "https://100680ad546ce6a5-dsh.webpodapps.top/?embed=1&provision=1&pod=docs");
		assert.deepEqual(fetched, ["https://dsh.webpod.top/_partitions", "http://localhost:8090/_partitions", "https://dsh.webpod.top/_partitions"]);
		// (a deployment without partitions: ENOSYS)
		await assert.rejects(embedUrl({ origin: "https://old.example" }), (e: EmbedError) => e.code === "ENOSYS");
	} finally {
		delete g.location;
		g.fetch = realFetch;
	}
});

test("podOptions and WEBDSH_ALLOW", () => {
	const o = podOptions({ origin: "https://dsh-staging.webpod.top/x" });
	assert.equal(o.network.corsProxy, "https://dsh-staging.webpod.top/_proxy");
	assert.deepEqual(o.network.routes.map((r) => r.host), ["github.com", "gitlab.com", "bitbucket.org"]);
	assert.deepEqual({ image: o.image, hostExec: o.hostExec, waitFor: o.waitFor }, { image: "node-fast", hostExec: { node: true }, waitFor: "host" });
	// (Linux is the page's to give: a pod without an engine cannot be on-demand)
	assert.equal("guest" in o, false);
	assert.deepEqual(WEBDSH_ALLOW, { fs: true, spawn: true, net: true, hostExec: true, attachGuest: true });
	assert.ok(Object.isFrozen(WEBDSH_ALLOW));
});
