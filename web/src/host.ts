// The Host: DeepSeek Harness's Host plugin tree, a host process of the pod (host/webdsh-host.mjs, in the tree at its
// prefix). It listens on a port of the pod; once it does it writes a line READY_MARK + JSON to its stdout, with its
// launch URL and the index injections the Client's boot needs (host/webdsh-host.mjs).
import type { Pod } from "@webpodjs/sdk";
import type { TreeManifest } from "./hostTree";

/** The Host's port in the pod (dsh.json). */
export const HOST_PORT = __WEBDSH_DSH__.port;
/** The Host's origin, as the pod's processes and pod.fetch reach it. */
export const HOST_ORIGIN = "http://127.0.0.1:" + HOST_PORT;
/** The Host's home ($HOME: its .dsh, profiles, sessions), in the pod's storage. */
export const HOST_HOME = "/root";

const READY_MARK = "\x1eWEBDSH-READY ";
const FATAL_MARK = "\x1eWEBDSH-FATAL ";

/** What the Host says once it listens. */
export interface HostReady {
	port: number;
	/** The launch URL: signing in with it gives the session cookie (carrier.ts, signIn). */
	url: string;
	/** The webserver's index injections (@deepseek-ai/dsh-host-webserver's IndexInjection rows). */
	injections: unknown[];
}

const log = (...args: unknown[]) => console.info("[webdsh] host:", ...args);

/** Starts the Host: resolves once it listens, with what it said. */
export async function startHost(pod: Pod, manifest: TreeManifest, profile = "web"): Promise<HostReady> {
	const t0 = performance.now();
	const p = pod.spawn("node", [manifest.prefix + "/webdsh-host.mjs", "--profile", profile, "--port", String(HOST_PORT)], {
		cwd: "/workspace",
		env: { HOME: HOST_HOME },
	});
	const td = new TextDecoder();
	let ready!: (r: HostReady) => void, failed!: (e: Error) => void;
	const result = new Promise<HostReady>((resolve, reject) => { ready = resolve; failed = reject; });
	const pump = async (stream: ReadableStream<Uint8Array>, write: (line: string) => void) => {
		const reader = stream.getReader();
		let rest = "";
		for (;;) {
			const { value, done } = await reader.read();
			if (done) return;
			const lines = (rest + td.decode(value, { stream: true })).split("\n");
			rest = lines.pop()!;
			for (const line of lines) {
				if (line.startsWith(READY_MARK)) ready(JSON.parse(line.slice(READY_MARK.length)) as HostReady);
				else if (line.startsWith(FATAL_MARK)) failed(new Error("the Host failed to start: " + (JSON.parse(line.slice(FATAL_MARK.length)) as { message: string }).message));
				else write(line);
			}
		}
	};
	void pump(p.stdout, (t) => console.debug("[webdsh] host:", t)).catch(() => {});
	void pump(p.stderr, (t) => console.warn("[webdsh] host:", t)).catch(() => {});
	p.exit.then((e) => failed(new Error("the Host exited: " + JSON.stringify(e))), failed);
	const r = await result;
	log(manifest.version + " listening on " + r.port + " after " + Math.round(performance.now() - t0) + " ms");
	return r;
}
