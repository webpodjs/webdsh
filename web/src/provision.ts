// What a page that embeds WebDSH gives it besides its pod (docs/embedding.md): the DSH profile the Host boots, a patch
// layer of its own, plugin packages, the names of the credentials it provides. Checked as it arrives (it comes from
// another site), and written into the pod before the Host starts: the plugins into the profile's node_modules, the
// patch into a bundle of its own (webdsh-embed-config, rewritten at each start), listed in the profile's manifest after
// WebDSH's bundles and before the user's own cordis.patch.yml, which stays the user's.
import { importTar, type Pod } from "@webpodjs/sdk";
import { EmbedError } from "../../sdk/src/protocol.ts";
import profileTemplate from "../../packages/bundle/profile.json";
import { EMBED_BUNDLE, hasClientHalf, matchesIntegrity, PACKAGE_NAME, sha, type Plugin, type Provision } from "./provisionConfig";

export { parseProvision, type Provision } from "./provisionConfig";

/** WebDSH's own bundles, first in every profile the page writes (packages/bundle/profile.json). */
const BASE_BUNDLES: string[] = profileTemplate.dsh.profile.bundles;

/** The profile directory of `name` under the Host's home. */
export const profileDirectory = (home: string, name: string) => home + "/.dsh/profiles/" + name;

async function readJson(pod: Pod, path: string): Promise<Record<string, any> | undefined> {
	try {
		return JSON.parse(await pod.fs.readFile(path, "utf8"));
	} catch (e) {
		if ((e as { code?: string }).code === "ENOENT") return undefined;
		throw e;
	}
}

/** A script for the pod's node: downloads its first argument into its second (the pod's network: the browser's fetch). */
const DOWNLOAD = "const [url, out] = process.argv.slice(1); const r = await fetch(url); if (!r.ok) { console.error('HTTP ' + r.status); process.exit(1); } (await import('node:fs')).writeFileSync(out, Buffer.from(await r.arrayBuffer()));";

/**
 * Downloads `url` in the pod, into `file`, and returns its bytes: through the pod's network (its node's fetch), as the
 * page's own reaches its site only.
 */
async function podDownload(pod: Pod, url: string, file: string): Promise<Uint8Array> {
	// (in the workspace: a host process's cwd elsewhere would need Linux)
	const r = await pod.exec("node", ["--input-type=module", "-e", DOWNLOAD, url, file], { cwd: "/workspace" });
	if (r.code !== 0) throw new EmbedError(url + ": " + (r.stderr.trim().split("\n").pop() || "the download failed"), "ENOENT");
	return pod.fs.readFile(file);
}

/** A plugin's package as a tarball, checked against its integrity: npm's (its registry's metadata), or a URL's. */
async function download(pod: Pod, plugin: Extract<Plugin, { kind: "npm" | "url" }>, staging: string): Promise<{ tgz: Uint8Array; integrity: string }> {
	let url: string, integrity = plugin.integrity;
	if (plugin.kind === "npm") {
		const meta = JSON.parse(new TextDecoder().decode(await podDownload(pod, "https://registry.npmjs.org/" + plugin.name.replace("/", "%2F") + "/" + encodeURIComponent(plugin.version), staging + "/meta.json")));
		const dist = (meta as { dist?: { tarball?: string; integrity?: string } }).dist;
		if (!dist?.tarball || !dist.integrity) throw new EmbedError(plugin.name + "@" + plugin.version + ": no tarball in the registry's metadata", "ENOENT");
		if (integrity && integrity !== dist.integrity) throw new EmbedError(plugin.name + "@" + plugin.version + ": not the integrity given", "EINVAL");
		url = dist.tarball;
		integrity = dist.integrity;
	} else url = plugin.url;
	const tgz = await podDownload(pod, url, staging + "/package.tgz");
	if (integrity && !(await matchesIntegrity(tgz, integrity))) throw new EmbedError(url + ": not the integrity given", "EINVAL");
	return { tgz, integrity: integrity ?? "sha512-" + (await sha("SHA-512", tgz)) };
}

/** The marker of what was installed into a package's directory: the next start leaves the same one as it is. */
const MARKER = ".webdsh-installed";

/** A plugin with a Client half, where only Host halves may be given (a tab of a site's partition). */
const clientRefused = (name: string) => new EmbedError(name + ": a plugin with a Client half (browser code) cannot be given to WebDSH in a tab of its own; a Host plugin can", "EINVAL");

/**
 * Installs one plugin into `modules` (the profile's node_modules); returns its package name and version. `hostOnly`:
 * one with a Client half is refused (EINVAL), and not installed.
 */
async function install(pod: Pod, modules: string, plugin: Plugin, hostOnly: boolean): Promise<{ name: string; version: string }> {
	const enc = new TextEncoder();
	let id: string;
	if (plugin.kind === "files") {
		const parts: Uint8Array[] = [];
		for (const path of Object.keys(plugin.files).sort()) parts.push(enc.encode("\0" + path + "\0"), typeof plugin.files[path] === "string" ? enc.encode(plugin.files[path] as string) : (plugin.files[path] as Uint8Array));
		id = "files-" + (await sha("SHA-256", new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())));
	} else id = plugin.kind === "npm" ? plugin.name + "@" + plugin.version + (plugin.integrity ? " " + plugin.integrity : "") : plugin.url + (plugin.integrity ? " " + plugin.integrity : "");
	if (plugin.kind === "files" && hostOnly) {
		let pkg: Record<string, unknown>;
		try {
			const data = plugin.files["package.json"];
			pkg = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data));
		} catch {
			throw new EmbedError(plugin.name + ": its package.json is not JSON", "EINVAL");
		}
		if (hasClientHalf(pkg)) throw clientRefused(plugin.name);
	}
	if (plugin.kind !== "url") {
		const dir = modules + "/" + plugin.name;
		const installed = await pod.fs.readFile(dir + "/" + MARKER, "utf8").catch(() => undefined);
		const pkg = await readJson(pod, dir + "/package.json");
		if (installed === id && pkg?.name === plugin.name && !(hostOnly && hasClientHalf(pkg))) return { name: pkg.name, version: String(pkg.version ?? "0.0.0") };
	}
	const staging = modules + "/.webdsh-staging-" + crypto.randomUUID();
	await pod.fs.mkdir(staging, { recursive: true });
	try {
		if (plugin.kind === "files") {
			for (const [path, data] of Object.entries(plugin.files)) {
				const file = staging + "/package/" + path;
				await pod.fs.mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
				await pod.fs.writeFile(file, data, { durable: false });
			}
		} else {
			const { tgz } = await download(pod, plugin, staging);
			await importTar(pod.fs, new Blob([tgz as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")), staging);
		}
		// (npm's tarballs have their files in package/)
		const root = staging + "/package";
		const pkg = await readJson(pod, root + "/package.json");
		if (!pkg || typeof pkg.name !== "string" || !PACKAGE_NAME.test(pkg.name)) throw new EmbedError("a plugin without a package.json naming it", "EINVAL");
		if (plugin.kind !== "url" && pkg.name !== plugin.name) throw new EmbedError(plugin.name + ": its package.json names " + pkg.name, "EINVAL");
		if (pkg.name === EMBED_BUNDLE) throw new EmbedError(EMBED_BUNDLE + " is WebDSH's", "EINVAL");
		if (hostOnly && hasClientHalf(pkg)) throw clientRefused(pkg.name);
		if (plugin.kind === "url") {
			const installed = await pod.fs.readFile(modules + "/" + pkg.name + "/" + MARKER, "utf8").catch(() => undefined);
			if (installed === id) return { name: pkg.name, version: String(pkg.version ?? "0.0.0") };
		}
		await pod.fs.writeFile(root + "/" + MARKER, id, { durable: false });
		const dir = modules + "/" + pkg.name;
		await pod.fs.mkdir(dir.slice(0, dir.lastIndexOf("/")), { recursive: true });
		await pod.fs.rm(dir, { recursive: true, force: true });
		await pod.fs.rename(root, dir);
		return { name: pkg.name, version: String(pkg.version ?? "0.0.0") };
	} finally {
		await pod.fs.rm(staging, { recursive: true, force: true }).catch(() => {});
	}
}

/**
 * Writes the provision into the pod: the profile's manifest (WebDSH's bundles first, the page's after them, each
 * once; what the user installed stays), its plugins and the page's patch bundle. Returns the profile's name.
 * `hostOnly`: plugins with a Client half are refused (EINVAL): a tab of a site's partition runs none of the site's
 * browser code.
 */
export async function applyProvision(pod: Pod, home: string, provision: Provision, defaultProfile: string, options: { hostOnly?: boolean } = {}): Promise<string> {
	const name = provision.profile?.name ?? defaultProfile;
	const dir = profileDirectory(home, name);
	const modules = dir + "/node_modules";
	await pod.fs.mkdir(modules, { recursive: true });
	const installed: Record<string, string> = {};
	for (const plugin of provision.plugins) {
		const { name: pkg, version } = await install(pod, modules, plugin, options.hostOnly === true);
		installed[pkg] = version;
	}
	const patch = provision.profile?.patch;
	const embedDir = modules + "/" + EMBED_BUNDLE;
	if (patch) {
		await pod.fs.mkdir(embedDir, { recursive: true });
		await pod.fs.writeFile(embedDir + "/package.json", JSON.stringify({ name: EMBED_BUNDLE, version: "0.0.0", private: true, dsh: { bundle: { patch: "./cordis.patch.yml" } } }, null, 2) + "\n");
		await pod.fs.writeFile(embedDir + "/cordis.patch.yml", patch.endsWith("\n") ? patch : patch + "\n");
	} else await pod.fs.rm(embedDir, { recursive: true, force: true });
	const manifest: Record<string, any> = (await readJson(pod, dir + "/package.json")) ?? structuredClone(profileTemplate);
	manifest.dsh ??= {};
	manifest.dsh.profile ??= {};
	const current: string[] = Array.isArray(manifest.dsh.profile.bundles) ? manifest.dsh.profile.bundles.filter((b: unknown) => typeof b === "string") : [];
	const wanted = [...BASE_BUNDLES, ...(provision.profile?.bundles ?? []), ...(patch ? [EMBED_BUNDLE] : [])];
	const rest = current.filter((b) => !wanted.includes(b) && b !== EMBED_BUNDLE);
	const bundles = [...BASE_BUNDLES, ...(provision.profile?.bundles ?? []), ...rest, ...(patch ? [EMBED_BUNDLE] : [])];
	const before = JSON.stringify(manifest);
	manifest.dsh.profile.bundles = bundles;
	if (Object.keys(installed).length) manifest.dependencies = { ...(manifest.dependencies ?? {}), ...installed };
	if (JSON.stringify(manifest) !== before || !(await readJson(pod, dir + "/package.json"))) await pod.fs.writeFile(dir + "/package.json", JSON.stringify(manifest, null, 2) + "\n");
	return name;
}
