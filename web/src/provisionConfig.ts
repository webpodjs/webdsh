// What a page that embeds WebDSH gives it besides its pod (provision.ts): checked as it arrives, as it comes from
// another site.
import { EmbedError } from "../../sdk/src/protocol.ts";

/** A plugin package, as checked. */
export type Plugin =
	| { kind: "npm"; name: string; version: string; integrity?: string }
	| { kind: "url"; url: string; integrity?: string }
	| { kind: "files"; name: string; files: Record<string, string | Uint8Array> };

/** A provision, as checked. */
export interface Provision {
	profile?: { name?: string; bundles: string[]; patch?: string };
	plugins: Plugin[];
	credentials: string[];
}

/** The bundle that carries the embedding page's patch. */
export const EMBED_BUNDLE = "webdsh-embed-config";

export const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const PROFILE_NAME = /^(?!\.{1,2}$)[\w.-]{1,40}$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const INTEGRITY = /^sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}$/;
const REFERENCE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_PATCH = 256 * 1024;
const MAX_FILES = 2000;
const MAX_BYTES = 32 * 1024 * 1024;

const bad = (why: string) => new EmbedError(why, "EINVAL");
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A file's path in a package of files: relative, no `..`, no empty parts. */
function checkPath(path: string): void {
	if (!path || path.length > 512 || path.startsWith("/") || path.includes("\\") || path.includes("\0") || path.split("/").some((p) => p === "" || p === "." || p === "..")) throw bad("plugins: a file path relative to the package: " + JSON.stringify(path));
}

function parsePlugin(v: unknown): Plugin {
	if (!isRecord(v)) throw bad("plugins: an entry is { name, version } | { url } | { name, files }");
	const integrity = v.integrity === undefined ? undefined : typeof v.integrity === "string" && INTEGRITY.test(v.integrity) ? v.integrity : (() => { throw bad("plugins: integrity: sha256-, sha384- or sha512-<base64>"); })();
	if (typeof v.url === "string") {
		let url: URL;
		try { url = new URL(v.url); } catch { throw bad("plugins: url: " + v.url); }
		if (url.protocol !== "https:") throw bad("plugins: url: https only");
		return { kind: "url", url: url.href, ...(integrity ? { integrity } : {}) };
	}
	if (typeof v.name !== "string" || !PACKAGE_NAME.test(v.name) || v.name.length > 214) throw bad("plugins: name: an npm package name");
	if (v.name === EMBED_BUNDLE) throw bad("plugins: " + EMBED_BUNDLE + " is WebDSH's");
	if (isRecord(v.files)) {
		const files: Record<string, string | Uint8Array> = {};
		let n = 0, bytes = 0;
		for (const [path, data] of Object.entries(v.files)) {
			checkPath(path);
			if (typeof data !== "string" && !(data instanceof Uint8Array)) throw bad("plugins: " + path + ": a string or bytes");
			bytes += typeof data === "string" ? data.length : data.byteLength;
			if (++n > MAX_FILES || bytes > MAX_BYTES) throw bad("plugins: up to " + MAX_FILES + " files, " + MAX_BYTES / 1048576 + " MB");
			files[path] = data;
		}
		if (!("package.json" in files)) throw bad("plugins: " + v.name + ": no package.json");
		return { kind: "files", name: v.name, files };
	}
	if (typeof v.version !== "string" || !VERSION.test(v.version)) throw bad("plugins: version: an exact version");
	return { kind: "npm", name: v.name, version: v.version, ...(integrity ? { integrity } : {}) };
}

/** A provision as received from another page (config.apply), checked; an EmbedError of code EINVAL otherwise. */
export function parseProvision(v: unknown): Provision {
	if (!isRecord(v)) throw bad("config: an object");
	const out: Provision = { plugins: [], credentials: [] };
	if (v.profile !== undefined) {
		const p = v.profile;
		if (!isRecord(p)) throw bad("profile: an object");
		if (p.name !== undefined && (typeof p.name !== "string" || !PROFILE_NAME.test(p.name))) throw bad("profile: name: letters, digits, ., _ and - (up to 40)");
		const bundles = p.bundles === undefined ? [] : p.bundles;
		if (!Array.isArray(bundles) || bundles.length > 32 || !bundles.every((b) => typeof b === "string" && PACKAGE_NAME.test(b) && b !== EMBED_BUNDLE)) throw bad("profile: bundles: up to 32 package names");
		if (p.patch !== undefined && (typeof p.patch !== "string" || p.patch.length > MAX_PATCH)) throw bad("profile: patch: YAML, up to 256 KB");
		out.profile = { ...(p.name ? { name: p.name as string } : {}), bundles: [...new Set(bundles as string[])], ...(p.patch ? { patch: p.patch as string } : {}) };
	}
	if (v.plugins !== undefined) {
		if (!Array.isArray(v.plugins) || v.plugins.length > 32) throw bad("plugins: up to 32");
		out.plugins = v.plugins.map(parsePlugin);
	}
	if (v.credentials !== undefined) {
		if (!Array.isArray(v.credentials) || v.credentials.length > 32 || !v.credentials.every((c) => typeof c === "string" && REFERENCE.test(c))) throw bad("credentials: up to 32 reference names");
		out.credentials = [...new Set(v.credentials as string[])];
	}
	return out;
}


/** The base64 digest of `data` (`algorithm`: Web Crypto's name). */
export async function sha(algorithm: string, data: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest(algorithm, data as BufferSource);
	return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

/** Whether `data` is what an integrity string (Subresource Integrity's form, as npm's) names. */
export async function matchesIntegrity(data: Uint8Array, integrity: string): Promise<boolean> {
	const [algo, expected] = [integrity.slice(0, integrity.indexOf("-")), integrity.slice(integrity.indexOf("-") + 1)];
	const name = algo === "sha256" ? "SHA-256" : algo === "sha384" ? "SHA-384" : algo === "sha512" ? "SHA-512" : undefined;
	return !!name && (await sha(name, data)) === expected;
}

/**
 * Whether a package has a Client half: browser code DSH's Client loads (its manifest's `dsh.client`, as WebDSH's own
 * plugins declare it, or a `./client` export).
 */
export function hasClientHalf(pkg: Record<string, unknown>): boolean {
	const dsh = pkg.dsh as Record<string, unknown> | undefined;
	if (dsh && typeof dsh === "object" && dsh.client !== undefined) return true;
	const exports = pkg.exports;
	return !!exports && typeof exports === "object" && Object.keys(exports).some((k) => k === "./client" || k.startsWith("./client/"));
}
