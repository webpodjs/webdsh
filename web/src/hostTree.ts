// The Host's files: DeepSeek Harness's release and the Host launcher, a read-only tree for host processes
// (pack/pack.mjs: dsh-tree.json and its chunks), mounted at its prefix. The page reads the chunks it has (kept in the
// Cache API by their hashes) from its start and downloads the others, and adds the tree to the pod's host processes
// once both are there (pod.hostExec.addTree). As WebCode's web/src/server.ts does with its server's tree.
import type { Pod } from "@webpodjs/sdk";

/** Where the page serves the packed tree (dsh-tree.json, its chunks). */
const TREE_URL = new URL("dsh/", document.baseURI).href;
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
	index?: { url: string; size: number; sha256: string };
}

/** A chunk of the tree: whole entries of it, gzipped. `size` and `sha256`: the file's as served; `offset` and `rawSize`: its bytes in the tree. */
export interface TreeChunk { url: string; size: number; sha256: string; encoding?: "gzip"; offset: number; rawSize: number; rawSha256: string }

const log = (...args: unknown[]) => console.info("[webdsh] host tree:", ...args);

async function sha256(buf: ArrayBuffer): Promise<string> {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether bytes fetched for a chunk are it: the file as served, or its bytes already decoded (a server that sent it with Content-Encoding). */
async function isChunk(chunk: TreeChunk, data: ArrayBuffer): Promise<boolean> {
	if (data.byteLength === chunk.size) return (await sha256(data)) === chunk.sha256;
	if (data.byteLength === chunk.rawSize) return (await sha256(data)) === chunk.rawSha256;
	return false;
}

/** A chunk's bytes in the tree: gunzipped, unless what came is not gzip (the browser already undid a Content-Encoding). */
async function decodeChunk(chunk: TreeChunk, data: ArrayBuffer): Promise<Uint8Array> {
	const b = new Uint8Array(data);
	if (chunk.encoding !== "gzip" || b[0] !== 0x1f || b[1] !== 0x8b) return b;
	const out = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
	if (out.byteLength !== chunk.rawSize) throw new Error(chunk.url + ": " + out.byteLength + " bytes, not " + chunk.rawSize);
	return out;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
	const r = await fetch(url);
	if (!r.ok) throw new Error(url + ": HTTP " + r.status);
	return r.arrayBuffer();
}

/** The tree's manifest, fetched from the page's start. */
export const treeManifest: Promise<TreeManifest> = (async () => {
	const url = new URL("dsh-tree.json", TREE_URL).href;
	const r = await fetch(url, { cache: "no-cache" });
	if (!r.ok) throw new Error(url + ": HTTP " + r.status + " (node pack/pack.mjs)");
	return (await r.json()) as TreeManifest;
})();
treeManifest.catch(() => {});

/** The tree: its chunks' concatenation. Chunks in the Cache API are read at once, the others downloaded. */
async function loadTree(): Promise<{ manifest: TreeManifest; tree: ArrayBuffer }> {
	const t0 = performance.now();
	const manifest = await treeManifest;
	const manifestUrl = new URL("dsh-tree.json", TREE_URL).href;
	const cache = await caches.open(CACHE).catch(() => undefined);
	const out = new Uint8Array(manifest.size);
	const urls = new Set<string>();
	let downloaded = 0;
	await Promise.all(manifest.chunks.map(async (c) => {
		const url = new URL(c.url, manifestUrl).href;
		urls.add(url);
		let buf = await (await cache?.match(url))?.arrayBuffer();
		if (!buf || (buf.byteLength !== c.size && buf.byteLength !== c.rawSize)) {
			buf = await fetchBytes(url);
			if (!(await isChunk(c, buf))) throw new Error(url + ": not the chunk dsh-tree.json names");
			await cache?.put(url, new Response(buf.slice(0))).catch(() => {});
			downloaded++;
		}
		out.set(await decodeChunk(c, buf), c.offset);
	}));
	// Chunks of other builds go.
	for (const k of (await cache?.keys()) ?? []) if (!urls.has(k.url)) void cache!.delete(k);
	log(manifest.version + ": " + manifest.files + " files" + (downloaded ? " (" + downloaded + " of " + manifest.chunks.length + " chunks downloaded)" : "") + " in " + Math.round(performance.now() - t0) + " ms");
	return { manifest, tree: out.buffer };
}

/** The tree, from the page's start; let go of once added to the pod's host processes. */
let tree: Promise<{ manifest: TreeManifest; tree?: ArrayBuffer }> = loadTree();
tree.catch(() => {});

/** Adds the tree to the pod's host processes, once both are there. */
export async function addHostTree(pod: Pod): Promise<TreeManifest> {
	const t = await tree;
	if (t.tree) {
		const t0 = performance.now();
		await pod.hostExec.addTree(t.tree, { roots: [t.manifest.prefix] });
		tree = Promise.resolve({ manifest: t.manifest });
		log("added in " + Math.round(performance.now() - t0) + " ms");
	}
	return t.manifest;
}
