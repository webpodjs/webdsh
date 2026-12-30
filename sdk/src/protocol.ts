// The embedding protocol of WebDSH (docs/embedding.md): what a page and the WebDSH frame or tab it drives say to each
// other, and the checks both ends make. WebCode's SDK speaks the same protocol, with `webcode` for `webdsh`.

/** The protocol's version: the `version` of the handshake's messages. */
export const PROTOCOL = 1;

/** What a WebDSH frame or tab can be given, as its ready message lists it (`features`). */
export const FEATURES = Object.freeze(["pod.attach", "github", "config.profile", "config.plugins", "credentials", "partition"] as const);
export type Feature = (typeof FEATURES)[number];

/** Message types of the handshake. */
export const MESSAGES = Object.freeze({
	embedReady: "webdsh-embed-ready",
	embedConnect: "webdsh-embed-connect",
	attachReady: "webdsh-attach-ready",
	attach: "webdsh-attach",
	attachResult: "webdsh-attach-result",
});

/**
 * An error of the protocol: `code` is an errno name when it has one: `EINVAL` (what was given is not valid),
 * `ENOSYS` (not in this release), `EACCES` (not this origin's), `EPERM` (the user said no), `EBUSY` (started
 * already), `ETIMEDOUT`, `ECANCELED` (the tab was closed).
 */
export class EmbedError extends Error {
	readonly code?: string;
	constructor(message: string, code?: string) {
		super(message);
		this.name = "EmbedError";
		this.code = code;
	}
}

/** A GitHub sign-in a page gives WebDSH: kept in WebDSH's memory only, never stored. */
export interface GitHubSession {
	/** An OAuth token of the account. */
	readonly accessToken: string;
	/** The token's scopes. */
	readonly scopes: readonly string[];
	/** The account: GitHub's numeric user id, and its login. */
	readonly account: { readonly id: string | number; readonly label: string };
}

/** The scopes WebDSH's GitHub sign-in asks for (git over HTTPS, workflows, the account's email). */
export const GITHUB_SCOPES: readonly string[] = Object.freeze(["repo", "workflow", "user:email", "read:user"]);

/**
 * A GitHub session as received (from another page), checked: a session, `null` (none, and no sign-in), or undefined
 * (nothing given). Throws an EmbedError of code EINVAL for anything else.
 */
export function parseGitHubSession(value: unknown): { accessToken: string; scopes: string[]; account: { id: string; label: string } } | null | undefined {
	if (value === undefined || value === null) return value;
	const bad = (why: string) => new EmbedError("github: " + why, "EINVAL");
	if (typeof value !== "object") throw bad("not a session");
	const v = value as { accessToken?: unknown; scopes?: unknown; account?: { id?: unknown; label?: unknown } };
	if (typeof v.accessToken !== "string" || !v.accessToken || v.accessToken.length > 4096 || /\s/.test(v.accessToken)) throw bad("accessToken: a token");
	if (!Array.isArray(v.scopes) || v.scopes.length > 32 || !v.scopes.every((s) => typeof s === "string" && s.length > 0 && s.length <= 100)) throw bad("scopes: up to 32 strings");
	const id = typeof v.account?.id === "number" ? String(v.account.id) : v.account?.id;
	if (typeof id !== "string" || !/^\d{1,20}$/.test(id)) throw bad("account.id: GitHub's numeric user id");
	const label = v.account?.label;
	if (typeof label !== "string" || !label || label.length > 100) throw bad("account.label: the account's login");
	return { accessToken: v.accessToken, scopes: [...v.scopes] as string[], account: { id, label } };
}

/**
 * The key of a site's partition: the first 16 hex digits of the SHA-256 of its origin (`new URL(origin).origin`'s UTF-8 bytes). An
 * embedding site's pods, credentials and stored state are named after it, and a tab of WebDSH opened on its pod is on
 * a subdomain named after it.
 */
export async function partitionKey(origin: string): Promise<string> {
	let normalized = origin;
	try {
		normalized = new URL(origin).origin;
	} catch {}
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
	return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A partition key's form. */
export const PARTITION_KEY = /^[0-9a-f]{16}$/;

/**
 * The origin of a site's partition of WebDSH: `template`, the deployment's (its `/_partitions`: as
 * `https://{key}-dsh.webpodapps.top`), with the site's key for `{key}`. The template must have `{key}` in its host
 * and be an origin: https, or http on a loopback name.
 */
export function partitionOrigin(template: string, key: string): string {
	if (!PARTITION_KEY.test(key)) throw new EmbedError("not a partition key: " + key, "EINVAL");
	let url: URL;
	try {
		url = new URL(template.replace("{key}", key));
	} catch {
		throw new EmbedError("not a partitions' origin: " + template, "EINVAL");
	}
	const host = url.hostname.toLowerCase();
	const loopback = host === "localhost" || host.endsWith(".localhost");
	if (!template.includes("{key}") || !host.startsWith(key) || (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) || url.origin + "/" !== url.href.replace(/\/?$/, "/")) {
		throw new EmbedError("not a partitions' origin: " + template, "EINVAL");
	}
	return url.origin;
}

/**
 * The origin of WebDSH's sites' partitions at `origin` (a deployment, as https://dsh.webpod.top), as it says
 * (`/_partitions`): a template with `{key}` for a site's key.
 */
export async function partitions(origin: string): Promise<string> {
	let template: unknown;
	try {
		const r = await fetch(new URL("/_partitions", origin), { credentials: "omit" });
		if (!r.ok) throw new Error("HTTP " + r.status);
		template = ((await r.json()) as { partitions?: unknown }).partitions;
	} catch (e) {
		throw new EmbedError("WebDSH at " + origin + " does not say where its sites' partitions are (" + ((e as Error)?.message ?? e) + ")", "ENOSYS");
	}
	if (typeof template !== "string") throw new EmbedError("WebDSH at " + origin + " has no sites' partitions", "ENOSYS");
	partitionOrigin(template, "0000000000000000");
	return template;
}
