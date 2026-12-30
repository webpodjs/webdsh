import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { pageMode, partitionOfHost } from "./src/embedMode.ts";
import { embedPodId } from "./src/podId.ts";
import { hasClientHalf, matchesIntegrity, parseProvision } from "./src/provisionConfig.ts";

const q = (s: string) => new URLSearchParams(s);

const HOSTS = ["dsh.webpod.top", "dsh-staging.webpod.top"];
const K = "0123456789abcdef";

test("partitionOfHost: <key>-<a host of WebDSH's>, or <key>.localhost; nothing else", () => {
	assert.equal(partitionOfHost(K + "-dsh.webpod.top", HOSTS), K);
	assert.equal(partitionOfHost(K.toUpperCase() + "-DSH-STAGING.webpod.top.", HOSTS), K);
	assert.equal(partitionOfHost(K + ".localhost", HOSTS), K);
	for (const h of ["dsh.webpod.top", K + "-code.webpod.top", K + "-dsh.webpod.top.evil.example", K + ".dsh.webpod.top", "x" + K + "-dsh.webpod.top", K.slice(1) + "-dsh.webpod.top", K + "-dsh-x.webpod.top", K + ".x.localhost", "localhost"]) {
		assert.equal(partitionOfHost(h, HOSTS), undefined, h);
	}
});

test("pageMode: on a partition's host, an iframe with ?embed=1 or a tab; WebDSH's own page on any other", () => {
	assert.deepEqual(pageMode("dsh.webpod.top", q(""), false, HOSTS), { kind: "page" });
	// (WebDSH's own host is never an embed: its storage is the user's own)
	assert.deepEqual(pageMode("dsh.webpod.top", q("embed=1"), true, HOSTS), { kind: "page" });
	assert.deepEqual(pageMode(K + "-dsh.webpod.top", q("embed=1"), true, HOSTS), { kind: "embed", key: K, attach: false, provision: false });
	assert.deepEqual(pageMode(K + "-dsh.webpod.top", q("embed=1&attach=1"), true, HOSTS), { kind: "embed", key: K, attach: true, provision: false });
	assert.deepEqual(pageMode(K + ".localhost", q("embed=1&provision=1"), true, HOSTS), { kind: "embed", key: K, attach: false, provision: true });
	assert.deepEqual(pageMode(K + "-dsh.webpod.top", q("attach=1"), false, HOSTS), { kind: "site", key: K });
	assert.deepEqual(pageMode(K + "-dsh.webpod.top", q("embed=1"), false, HOSTS), { kind: "site", key: K });
	assert.deepEqual(pageMode(K + "-evil.example", q("embed=1"), true, HOSTS), { kind: "page" });
});

test("embedPodId: embed-<key>-<name>, never one of WebDSH's own page's", () => {
	assert.equal(embedPodId("0123456789abcdef"), "embed-0123456789abcdef-default");
	assert.equal(embedPodId("0123456789abcdef", "docs.v2"), "embed-0123456789abcdef-docs.v2");
	assert.equal(embedPodId("0123456789abcdef", "../x"), "embed-0123456789abcdef-default");
	assert.equal(embedPodId("0123456789abcdef", "x".repeat(41)), "embed-0123456789abcdef-default");
});

test("parseProvision: profile, plugins and credentials, checked", () => {
	assert.deepEqual(parseProvision({}), { plugins: [], credentials: [] });
	const p = parseProvision({
		profile: { name: "acme", bundles: ["@acme/dsh-tools", "@acme/dsh-tools"], patch: "- id: x\n  disabled: true\n" },
		plugins: [
			{ name: "@acme/dsh-tools", version: "1.2.0", integrity: "sha512-AAAA" },
			{ url: "https://acme.example/x.tgz" },
			{ name: "inline", files: { "package.json": "{}", "lib/index.js": new Uint8Array([1]) } },
		],
		credentials: ["DEEPSEEK_API_KEY", "DEEPSEEK_API_KEY"],
	});
	assert.deepEqual(p.profile, { name: "acme", bundles: ["@acme/dsh-tools"], patch: "- id: x\n  disabled: true\n" });
	assert.deepEqual(p.plugins.map((x) => x.kind), ["npm", "url", "files"]);
	assert.deepEqual(p.credentials, ["DEEPSEEK_API_KEY"]);
	const bad: unknown[] = [
		null, [], { profile: { name: "../x" } }, { profile: { name: "." } }, { profile: { bundles: ["Not A Name"] } }, { profile: { bundles: ["webdsh-embed-config"] } },
		{ profile: { patch: "x".repeat(256 * 1024 + 1) } }, { plugins: [{ name: "x", version: "^1" }] }, { plugins: [{ url: "http://acme.example/x.tgz" }] },
		{ plugins: [{ name: "x", version: "1.0.0", integrity: "md5-x" }] }, { plugins: [{ name: "x", files: { "../a": "" , "package.json": "{}" } }] },
		{ plugins: [{ name: "x", files: { "a.js": "" } }] }, { plugins: [{ name: "webdsh-embed-config", version: "1.0.0" }] },
		{ credentials: ["not-a-name"] }, { plugins: Array(33).fill({ name: "x", version: "1.0.0" }) },
	];
	for (const v of bad) assert.throws(() => parseProvision(v), (e: { code?: string }) => e.code === "EINVAL", JSON.stringify(v)?.slice(0, 80));
});

test("matchesIntegrity: Subresource Integrity's form, as npm's", async () => {
	const data = new TextEncoder().encode("a package");
	const integrity = "sha512-" + createHash("sha512").update(data).digest("base64");
	assert.equal(await matchesIntegrity(data, integrity), true);
	assert.equal(await matchesIntegrity(data, "sha256-" + createHash("sha256").update(data).digest("base64")), true);
	assert.equal(await matchesIntegrity(new TextEncoder().encode("another"), integrity), false);
	assert.equal(await matchesIntegrity(data, "md5-x"), false);
});

test("hasClientHalf: dsh.client, or a ./client export", () => {
	assert.equal(hasClientHalf({ name: "x", dsh: { bundle: { patch: "./p.yml" }, client: { platform: "web" } } }), true);
	assert.equal(hasClientHalf({ name: "x", exports: { ".": "./lib/index.js", "./client": "./lib/client.js" } }), true);
	assert.equal(hasClientHalf({ name: "x", exports: { "./client/index.js": "./c.js" } }), true);
	assert.equal(hasClientHalf({ name: "x", dsh: { bundle: { patch: "./p.yml" } }, exports: { ".": "./lib/index.js" } }), false);
	assert.equal(hasClientHalf({ name: "x", exports: "./lib/index.js" }), false);
});
