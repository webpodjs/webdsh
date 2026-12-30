// The Host: DeepSeek Harness's Host plugin tree, a host process of the pod (host/webdsh-host.mjs, in the tree at its
// prefix). It listens on a port of the pod; once it does it writes a line READY_MARK + JSON to its stdout, with its
// launch URL and the index injections the Client's boot needs (host/webdsh-host.mjs).
import type { Pod } from "@webpodjs/sdk";
import profileTemplate from "../../packages/bundle/profile.json";
import { credentials as credentialStore, serveCredentials } from "./credentials";
import { forwardOpenRequests } from "./editor";
import type { TreeManifest } from "./hostTree";
import { showReloadPrompt } from "./stale";

/** The Host's port in the pod (dsh.json). */
export const HOST_PORT = __WEBDSH_DSH__.port;
/** The Host's origin on a port of the pod, as the pod's processes and pod.fetch reach it. */
export const hostOrigin = (port: number) => "http://127.0.0.1:" + port;
/** The Host's home ($HOME: its .dsh, profiles, sessions), in the pod's storage. */
export const HOST_HOME = "/root";

const READY_MARK = "\x1eWEBDSH-READY ";
const FATAL_MARK = "\x1eWEBDSH-FATAL ";

/** What the Host says once it listens. */
export interface HostReady {
	port: number;
	/** The launch URL: signing in with it gives the session cookie (carrier.ts, signIn). */
	url: string;
	/** The webserver's index injections (@deepseek-ai/dsh-host-webserver's IndexInjection rows), on DSH 0.2. */
	injections?: unknown[];
	/** DSH 0.4: the Host's route that answers the signed-in page with its index injections (hostInjections). */
	injectionsPath?: string;
}

const log = (...args: unknown[]) => console.info("[webdsh] host:", ...args);

/** The deployed site's device code flow, for a page whose own the Host cannot reach. */
const DEPLOYED_GITHUB_AUTH = "https://dsh.webpod.top/_auth/github";

/**
 * Where the Host asks for GitHub's device code (the site's /_auth/github, deploy/src/auth.js): VITE_WEBDSH_GITHUB_AUTH,
 * else the page's site's; the deployed site's for a page on a loopback address (the dev server), which the Host, in the
 * pod, cannot reach: the pod's loopback is its own.
 */
export function githubAuthEndpoint(page: { protocol: string; hostname: string; origin: string }, configured = import.meta.env.VITE_WEBDSH_GITHUB_AUTH): string {
	if (configured) return configured;
	const loopback = /^(localhost|127(\.\d+){3}|\[::1\])$/.test(page.hostname) || page.hostname.endsWith(".localhost");
	return loopback || page.protocol !== "https:" ? DEPLOYED_GITHUB_AUTH : page.origin + "/_auth/github";
}

/** The profile the page starts the Host with unless ?profile= names another (packages/bundle). */
export const DEFAULT_PROFILE = "webdsh";

/**
 * Writes the webdsh profile's manifest into the Host's home the first time: the profile directory is the Host's own
 * from then on (DeepSeek Harness rewrites its manifest and installs plugins there).
 */
async function initProfile(pod: Pod, profile: string): Promise<void> {
	if (profile !== DEFAULT_PROFILE) return;
	const dir = HOST_HOME + "/.dsh/profiles/" + profile;
	try {
		await pod.fs.stat(dir + "/package.json");
		return;
	} catch (e) {
		if ((e as { code?: string }).code !== "ENOENT") throw e;
	}
	await pod.fs.mkdir(dir, { recursive: true });
	await pod.fs.writeFile(dir + "/package.json", JSON.stringify(profileTemplate, null, 2) + "\n");
}

/** The index injections for the page: the ones the Host said, or (DSH 0.4) the signed-in page's, from the Host. */
export async function hostInjections(pod: Pod, ready: HostReady): Promise<unknown[]> {
	if (!ready.injectionsPath) return ready.injections ?? [];
	const r = await pod.fetch(hostOrigin(ready.port) + ready.injectionsPath);
	if (!r.ok) throw new Error("the Host refused the index injections: HTTP " + r.status);
	return (await r.json()) as unknown[];
}

/**
 * A port of the pod for the Host: `HOST_PORT`, else the next one nothing listens on (a pod of another page's may
 * have a server there).
 */
export async function freeHostPort(pod: Pod): Promise<number> {
	const taken = new Set((await pod.net.listening()).map((l) => l.port));
	let port = HOST_PORT;
	while (taken.has(port)) port++;
	return port;
}

/** Starts the Host: resolves once it listens, with what it said. `port`: its port in the pod (default HOST_PORT). */
export async function startHost(pod: Pod, manifest: TreeManifest, profile = DEFAULT_PROFILE, options: { port?: number; onExit?: () => void } = {}): Promise<HostReady> {
	const t0 = performance.now();
	const port = options.port ?? HOST_PORT;
	const [credentials] = await Promise.all([credentialStore, initProfile(pod, profile)]);
	// Its credentials come from the page's vault over its IPC channel (credentials.ts), so the Host has one.
	// WEBDSH_GITHUB_AUTH: GitHub's device code flow for the GitHub sign-in (packages/github).
	const env = { HOME: HOST_HOME, WEBDSH_GITHUB_AUTH: githubAuthEndpoint(location) };
	const p = pod.spawn("node", [manifest.prefix + "/webdsh-host.mjs", "--profile", profile, "--port", String(port)], { cwd: "/workspace", env, ipc: true });
	if (!p.ipc) {
		void p.kill("SIGKILL");
		throw new Error("the Host has no IPC channel: it did not start as a host process");
	}
	const stopServing = serveCredentials(credentials, p.ipc);
	// (and the files its xdg-open is asked for, which the editor opens: packages/editor)
	const stopForwarding = forwardOpenRequests(p.ipc);
	void p.exit.finally(() => { stopServing(); stopForwarding(); }).catch(() => {});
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
	// (without the launch URL's token: it signs whoever has it in)
	const redact = (t: string) => t.replace(/([?&]token=)[^&\s]+/g, "$1…");
	void pump(p.stdout, (t) => console.debug("[webdsh] host:", redact(t))).catch(() => {});
	void pump(p.stderr, (t) => console.warn("[webdsh] host:", redact(t))).catch(() => {});
	p.exit.then((e) => failed(new Error("the Host exited: " + JSON.stringify(e))), failed);
	const r = await result;
	log(manifest.version + " listening on " + r.port + " after " + Math.round(performance.now() - t0) + " ms");
	// Once it listened, the Client's connection is to it: if it stops, the Client says "Reconnecting" for good. The page
	// says so, and offers the reload that starts it again.
	void p.exit.then((e) => {
		console.error("[webdsh] the Host exited:", JSON.stringify(e));
		showReloadPrompt("stopped");
		options.onExit?.();
	}, () => {});
	return r;
}
