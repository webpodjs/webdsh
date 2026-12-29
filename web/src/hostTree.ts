// The Host's files: DeepSeek Harness's release and the Host launcher, a read-only tree for host processes
// (pack/pack.mjs: dsh-tree.json, its index and its chunks), mounted at its prefix. The page reads the chunks it has
// (kept in the Cache API by their hashes) and downloads the others. It adds the tree to the pod's host processes as soon
// as it has the tree's index (pod.hostExec.addTree of a deferred tree): host processes see every file at once, and a
// read of a file whose chunk is not in yet waits for it. The Host's start set (dsh-tree.json's start: its first chunks)
// is asked for from the page's start, the other chunks after it, in the background.
import type { Pod } from "@webpodjs/sdk";
import { isStaleBuild, showReloadPrompt, StaleBuildError } from "./stale";

/** Where the page serves the packed tree (dsh-tree.json, its index, its chunks). */
const TREE_URL = new URL("dsh/", document.baseURI).href;
const MANIFEST_URL = new URL("dsh-tree.json", TREE_URL).href;
const CACHE = "webdsh-host-tree";

/** pack/pack.mjs's dsh-tree.json. */
export interface TreeManifest {
	/** DeepSeek Harness's version. */
	version: string;
	/** Where host processes see the tree. */
	prefix: string;
	files: number;
	size: number;
	sha256: string;
	chunks: TreeChunk[];
	/** The tree's entries, in its order: [path below the prefix, mode, offset of its data in the tree, size, a link's target]. */
	index: TreeFile;
	/** The Host's start set: the first `chunks` chunks. */
	start: { chunks: number; files: number; size: number };
}

/** A file of the packed tree, gzipped. `size` and `sha256`: the file's as served; `rawSize` and `rawSha256`: its bytes. */
export interface TreeFile { url: string; size: number; sha256: string; encoding?: "gzip"; rawSize: number; rawSha256: string }
/** A chunk of the tree: whole entries of it; `offset`: its bytes' in the tree. */
export interface TreeChunk extends TreeFile { offset: number }

type IndexEntry = [path: string, mode: number, offset: number, size: number, target?: string];

const log = (...args: unknown[]) => console.info("[webdsh] host tree:", ...args);
const t0 = performance.now();
const since = () => Math.round(performance.now() - t0) + " ms";

async function sha256(buf: ArrayBuffer): Promise<string> {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether bytes fetched for a file of the tree are it: the file as served, or its bytes already decoded (a server that sent it with Content-Encoding). */
async function isFile(file: TreeFile, data: ArrayBuffer): Promise<boolean> {
	if (data.byteLength === file.size) return (await sha256(data)) === file.sha256;
	if (data.byteLength === file.rawSize) return (await sha256(data)) === file.rawSha256;
	return false;
}

/** A file's bytes (a chunk's in the tree): gunzipped, unless what came is not gzip (the browser already undid a Content-Encoding). */
async function decodeFile(file: TreeFile, data: ArrayBuffer): Promise<Uint8Array> {
	const b = new Uint8Array(data);
	if (file.encoding !== "gzip" || b[0] !== 0x1f || b[1] !== 0x8b) return b;
	const out = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
	if (out.byteLength !== file.rawSize) throw new Error(file.url + ": " + out.byteLength + " bytes, not " + file.rawSize);
	return out;
}

/**
 * How long a download waits before each new try: a request that failed (the network, a server error, a 404 just after
 * a deploy, while the site's new files are not on every edge yet) is tried again for about half a minute, within the
 * minute WebPod gives a part of a deferred tree to load.
 */
const RETRY_MS = [1000, 2000, 4000, 8000, 16000];

async function fetchBytes(url: string, priority: RequestPriority = "auto"): Promise<ArrayBuffer> {
	for (let attempt = 0; ; attempt++) {
		let error: Error;
		try {
			// (a try again past the HTTP cache, which may keep what failed)
			const r = await fetch(url, { priority, ...(attempt ? { cache: "reload" as const } : {}) });
			if (r.ok) return await r.arrayBuffer();
			// A chunk dsh-tree.json named that is still gone: a deploy replaced the site's files since the page loaded.
			error = r.status === 404 || r.status === 410 ? new StaleBuildError(url + ": HTTP " + r.status) : new Error(url + ": HTTP " + r.status);
		} catch (e) {
			error = e instanceof Error ? e : new Error(String(e));
		}
		const wait = RETRY_MS[attempt];
		if (wait === undefined) throw error;
		console.warn("[webdsh] host tree: " + error.message + "; trying again in " + wait / 1000 + " s");
		await new Promise((resolve) => setTimeout(resolve, wait));
	}
}

const cache = caches.open(CACHE).catch(() => undefined);
let downloaded = 0;

/** A file of the tree (a chunk, the index): from the Cache API, else downloaded, checked and kept there. */
async function cached(file: TreeFile, priority?: RequestPriority): Promise<Uint8Array> {
	const url = new URL(file.url, MANIFEST_URL).href, c = await cache;
	let buf = await (await c?.match(url))?.arrayBuffer();
	if (!buf || (buf.byteLength !== file.size && buf.byteLength !== file.rawSize)) {
		buf = await fetchBytes(url, priority);
		if (!(await isFile(file, buf))) throw new Error(url + ": not the file dsh-tree.json names");
		await c?.put(url, new Response(buf.slice(0))).catch(() => {});
		downloaded++;
	}
	return decodeFile(file, buf);
}

/** The tree's manifest, fetched from the page's start. */
export const treeManifest: Promise<TreeManifest> = (async () => {
	const r = await fetch(MANIFEST_URL, { cache: "no-cache" });
	if (!r.ok) throw new Error(MANIFEST_URL + ": HTTP " + r.status + " (node pack/pack.mjs)");
	return (await r.json()) as TreeManifest;
})();
treeManifest.catch(() => {});

/** Each chunk's bytes in the tree, asked for once. */
const chunks = new Map<number, Promise<Uint8Array>>();
function chunk(manifest: TreeManifest, i: number): Promise<Uint8Array> {
	let p = chunks.get(i);
	if (!p) {
		p = cached(manifest.chunks[i]!);
		chunks.set(i, p);
		// (one that failed is asked for again, at the next read that needs it)
		p.catch(() => chunks.get(i) === p && chunks.delete(i));
	}
	return p;
}

/** The tree's index, and its start set's chunks asked for: from the page's start. */
const index: Promise<IndexEntry[]> = (async () => {
	const manifest = await treeManifest;
	const entriesIn = cached(manifest.index, "high");
	for (let i = 0; i < manifest.start.chunks; i++) chunk(manifest, i).catch(() => {});
	const entries = JSON.parse(new TextDecoder().decode(await entriesIn)) as IndexEntry[];
	log(manifest.version + ": " + manifest.files + " files, its index after " + since());
	void Promise.all(Array.from({ length: manifest.start.chunks }, (_, i) => chunk(manifest, i))).then(() => log("the start set (" + manifest.start.chunks + " of " + manifest.chunks.length + " chunks) after " + since()), () => {});
	// Chunks of other builds go.
	const urls = new Set([manifest.index, ...manifest.chunks].map((f) => new URL(f.url, MANIFEST_URL).href));
	const c = await cache;
	for (const k of (await c?.keys()) ?? []) if (!urls.has(k.url)) void c!.delete(k);
	return entries;
})();
index.catch(() => {});

const complete = Promise.withResolvers<void>();
/** Every chunk of the tree is in the pod's host processes. */
export const hostTreeComplete = complete.promise;

/** Adds the tree to the pod's host processes, once the pod and the tree's index are there; its data comes after. */
export async function addHostTree(pod: Pod): Promise<TreeManifest> {
	const [manifest, entries] = await Promise.all([treeManifest, index]);
	const prefix = manifest.prefix;
	let left = manifest.chunks.length;
	await pod.hostExec.addTree({
		size: manifest.size,
		entries: entries.map(([p, ...rest]) => [prefix + "/" + p, ...rest]),
		parts: manifest.chunks.map((c) => ({ offset: c.offset, size: c.rawSize })),
		load: async (i) => {
			// (a chunk a deploy removed fails a read of the Host's, not the page's boot: the page asks to be reloaded here)
			const bytes = await chunk(manifest, i).catch((e) => {
				if (isStaleBuild(e)) showReloadPrompt();
				throw e;
			});
			chunks.delete(i);
			if (--left === 0) {
				log("all " + manifest.chunks.length + " chunks after " + since() + " (" + downloaded + " downloaded)");
				complete.resolve();
			}
			return bytes;
		},
	}, { roots: [prefix] });
	log("added after " + since());
	return manifest;
}
