// WebDSH's embedding SDK (docs/embedding.md): WebDSH (DeepSeek Harness, its Host in a pod) in an iframe of the page,
// on a pod of the page's or one of its own, or in a tab of its own on a pod of the page's. No dependencies.
import { EmbedError, FEATURES, GITHUB_SCOPES, MESSAGES, parseGitHubSession, partitionKey, partitionOrigin, partitions, PROTOCOL, type Feature, type GitHubSession } from "./protocol.ts";

export { EmbedError, FEATURES, GITHUB_SCOPES, parseGitHubSession, partitionKey, partitionOrigin, partitions, PROTOCOL, type Feature, type GitHubSession };

/** This site's partition of WebDSH at `origin`: where the deployment says its partitions are, with this site's key. */
async function sitePartition(origin: string): Promise<string> {
	return partitionOrigin(await partitions(origin), await partitionKey(location.origin));
}

/**
 * A pod of this page (WebPod's `Pod`, 0.8.0 and later): WebDSH attaches to it through one of its shares
 * (`pod.share()`) and runs its Host there, booting no pod of its own. Only its `share` is used.
 */
export interface SharedPod {
	share(options: { allow: Readonly<Record<string, boolean>>; onDetach?: "hangup" | "kill" | "keep" }): { readonly port: MessagePort; revoke(): void };
}

/**
 * What WebDSH asks of a pod it attaches to (the share's `allow`): its files, its processes (the Host, its tools,
 * terminals; the Host's IPC channel), its network (the Client's connection to the Host, previews, the model's API),
 * host processes' trees (the Host's files) and Linux, which it boots when a command needs it.
 */
export const WEBDSH_ALLOW: Readonly<Record<string, boolean>> = Object.freeze({ fs: true, spawn: true, net: true, hostExec: true, attachGuest: true });

const DEFAULT_ORIGIN = "https://dsh.webpod.top";
/** How long WebDSH's frame or tab has to say it is there. */
const READY_TIMEOUT = 30_000;

/**
 * What a page that boots a pod for WebDSH passes to WebPod's `bootPod` (its Vite plugin's) or `Pod.boot`, merged
 * into its own options: the image WebDSH's own pods have (`node-fast`: node, npm and WebPod's tools in Linux, for the
 * commands host processes cannot run), host processes (the Host is WebPod's host node, whatever the image), the pod
 * handed out once host processes run, and git's remotes through WebDSH's CORS proxy at `origin` (which answers the
 * execution origins its deployment lists). Linux itself is the page's to give: WebDSH boots it when a command needs it
 * if the pod has one to boot (`guest: "on-demand"`); a page's own `image`, after these, is the pod's. The image is a
 * name: `bootPod` resolves it to the plugin's copy, a bare `Pod.boot` in its execution origin from WebPod 0.8.2 on
 * (before, a label only: give `engine` with the image's URLs).
 */
export function podOptions(options: { origin?: string } = {}): { image: "node-fast"; hostExec: { node: true }; waitFor: "host"; network: { corsProxy: string; routes: { host: string; via: "cors-proxy" }[] } } {
	const origin = new URL(options.origin ?? DEFAULT_ORIGIN).origin;
	const hosts = ["github.com", "gitlab.com", "bitbucket.org"];
	return { image: "node-fast", hostExec: { node: true }, waitFor: "host", network: { corsProxy: origin + "/_proxy", routes: hosts.map((host) => ({ host, via: "cors-proxy" as const })) } };
}

/** A DSH plugin package to install into the profile: from npm, from a URL (a .tgz), or of files given here. */
export type PluginSource =
	| { readonly name: string; readonly version: string; readonly integrity?: string }
	| { readonly url: string; readonly integrity?: string }
	| { readonly name: string; readonly files: Readonly<Record<string, string | Uint8Array>> };

/** The DSH profile the Host boots, and what the page adds to it. */
export interface ProfileOptions {
	/** The profile's name (letters, digits, `.`, `_`, `-`; up to 40). Default `webdsh`. */
	readonly name?: string;
	/** Bundles stacked after WebDSH's own (package names: installed with `plugins`, or DSH's own). */
	readonly bundles?: readonly string[];
	/** A patch layer (cordis.patch.yml's YAML) applied after the bundles, before the user's own patch. */
	readonly patch?: string;
}

/** What a page gives WebDSH besides its pod. */
export interface Provision {
	readonly profile?: ProfileOptions;
	/**
	 * Plugin packages installed into the profile (its node_modules) before the Host starts. Each must carry what it
	 * needs: dependencies other than DSH's own are not installed. In a tab (`openOnPod`), Host plugins only: one with a
	 * Client half (`dsh.client`, a `./client` export) fails the attach with an `EmbedError` of code `EINVAL`.
	 */
	readonly plugins?: readonly PluginSource[];
	/**
	 * Credentials the page provides (by reference: `DEEPSEEK_API_KEY`, ...): a value, or a function asked each time
	 * the Host needs it. WebDSH keeps none of them; its own screens cannot change them.
	 */
	readonly credentials?: Readonly<Record<string, string | (() => string | undefined | null | Promise<string | undefined | null>)>>;
	/** The GitHub account WebDSH (and git in the pod) uses: a session, `null` (no GitHub sign-in at all), or a function returning one, asked each time WebDSH loads. Undefined: WebDSH's own sign-in. */
	readonly github?: GitHubSession | null | (() => GitHubSession | undefined | null | Promise<GitHubSession | undefined | null>);
	/** The folder the Client opens (default: WebDSH's default workspace). */
	readonly workspace?: string;
}

export interface EmbedOptions extends Provision {
	/**
	 * A pod of this page (`SharedPod`): WebDSH's Host runs there, on a share with `WEBDSH_ALLOW` (no pod of
	 * WebDSH's own, no cross-origin isolation needed in its frame). Or the name of a pod of WebDSH's own, in this site's
	 * partition (default `default`): the frame then needs cross-origin isolation, outside Chromium from this page too.
	 */
	readonly pod?: SharedPod | string;
	/** WebDSH's origin. Default `https://dsh.webpod.top`. */
	readonly origin?: string;
	/** The iframe's size (CSS: a number is pixels). Default 100% by 600px. */
	readonly width?: string | number;
	readonly height?: string | number;
}

/** What WebDSH tells the page. */
export interface EventMap {
	/** The Client has booted on the Host. */
	ready: Record<string, never>;
	/** The Host stopped: WebDSH offers a reload. */
	"host.exit": Record<string, never>;
	/** The user signed out of the GitHub account the page gave. */
	"github.signout": Record<string, never>;
	/** WebDSH could not start. */
	error: { message: string; code?: string };
}

/** WebDSH in an iframe of this page. */
export interface WebDSH {
	readonly iframe: HTMLIFrameElement;
	/** Resolves once the Client has booted (the `ready` event), each load of the frame anew. */
	readonly ready: Promise<void>;
	on<K extends keyof EventMap>(event: K, listener: (data: EventMap[K]) => void): () => void;
	/** Gives WebDSH another GitHub session (a rotated token), or none. */
	setGitHub(session: GitHubSession | null): Promise<void>;
	/**
	 * Removes the iframe. `deleteStorage`: first WebDSH closes its own pod and deletes what it keeps in this site's
	 * partition (its pod's files, its credentials); an `EmbedError` of code `EINVAL` with a pod of this page's.
	 */
	destroy(options?: { deleteStorage?: boolean }): Promise<void>;
}

/** WebDSH in a tab of its own on a pod of this page. */
export interface PodTab {
	on<K extends keyof EventMap>(event: K, listener: (data: EventMap[K]) => void): () => void;
	setGitHub(session: GitHubSession | null): Promise<void>;
	/** Ends WebDSH's hold on the pod (its share): its Host ends, and the tab says so. */
	close(): void;
}

/** A promise and its resolvers (Promise.withResolvers, for browsers before it). */
function deferred(): { promise: Promise<void>; resolve(): void; reject(error: Error): void } {
	let resolve!: () => void, reject!: (error: Error) => void;
	const promise = new Promise<void>((y, n) => ((resolve = y), (reject = n)));
	return { promise, resolve, reject };
}

type Pending = { resolve(value: unknown): void; reject(error: Error): void };
type Message = { id?: number; method?: string; params?: unknown[]; result?: unknown; error?: { message: string; code?: string }; event?: string; data?: unknown };

/** What a Provision needs of WebDSH, by the features its ready message lists. */
function needs(p: Provision, pod: boolean): Feature[] {
	const out: Feature[] = [];
	if (pod) out.push("pod.attach");
	if (p.github !== undefined) out.push("github");
	if (p.profile) out.push("config.profile");
	if (p.plugins?.length) out.push("config.plugins");
	if (p.credentials && Object.keys(p.credentials).length) out.push("credentials");
	return out;
}

/** What goes over the wire of a Provision: its data, without functions. */
function wireConfig(p: Provision): Record<string, unknown> {
	return {
		...(p.profile ? { profile: { name: p.profile.name, bundles: p.profile.bundles ? [...p.profile.bundles] : undefined, patch: p.profile.patch } } : {}),
		...(p.plugins?.length ? { plugins: p.plugins.map((s) => ({ ...s })) } : {}),
		...(p.credentials ? { credentials: Object.keys(p.credentials) } : {}),
		...(p.workspace ? { workspace: p.workspace } : {}),
	};
}

function wireGitHub(s: GitHubSession | null): { accessToken: string; scopes: string[]; account: { id: string; label: string } } | null {
	return s === null ? null : { accessToken: s.accessToken, scopes: [...s.scopes], account: { id: String(s.account.id), label: s.account.label } };
}

async function sessionOf(p: Provision): Promise<GitHubSession | null | undefined> {
	const g = p.github;
	const s = typeof g === "function" ? await Promise.resolve().then(g).catch(() => undefined) : g;
	return s === undefined || s === null ? s : parseGitHubSession(s)!;
}

/**
 * The RPC of one connection to WebDSH (a frame's load, a tab's): requests both ways, and events. Connected again on
 * each load of the frame or tab, with a new share of the pod.
 */
class Connection {
	private port: MessagePort | undefined;
	private nextId = 1;
	private readonly pending = new Map<number, Pending>();
	private readonly listeners = new Map<string, Set<(data: any) => void>>();
	private share: { revoke(): void } | undefined;
	private readyNow = deferred();
	features: readonly string[] = [];
	private readonly provision: Provision;
	private readonly pod: SharedPod | undefined;

	constructor(provision: Provision, pod: SharedPod | undefined) {
		this.provision = provision;
		this.pod = pod;
		this.readyNow.promise.catch(() => {});
		this.on("github.request", () => void this.sendGitHub().catch(() => {}));
	}

	get ready(): Promise<void> {
		return this.readyNow.promise;
	}

	on(event: string, listener: (data: any) => void): () => void {
		let set = this.listeners.get(event);
		if (!set) this.listeners.set(event, (set = new Set()));
		set.add(listener);
		return () => void set.delete(listener);
	}

	private emit(event: string, data: unknown): void {
		if (event === "ready") this.readyNow.resolve();
		if (event === "error") this.readyNow.reject(new EmbedError(String((data as { message?: unknown })?.message ?? "WebDSH failed"), (data as { code?: string })?.code));
		for (const l of [...(this.listeners.get(event) ?? [])]) l(data ?? {});
	}

	/** A new port for the page that just loaded (its features checked); returns the other end, to post. */
	private open(features: readonly string[], extra: Feature[] = []): MessagePort {
		this.close(false);
		this.features = features;
		const missing = [...needs(this.provision, !!this.pod), ...extra].filter((f) => !features.includes(f));
		if (missing.length) throw new EmbedError("WebDSH at this origin cannot take " + missing.join(", ") + " (an older release?)", "ENOSYS");
		// (each load boots the Client anew)
		this.readyNow = deferred();
		this.readyNow.promise.catch(() => {});
		const { port1, port2 } = new MessageChannel();
		this.port = port1;
		port1.onmessage = (event) => this.receive(event.data as Message);
		return port2;
	}

	/**
	 * A tab that just loaded (openOnPod): the attach message, with the provision and the GitHub session, the share's
	 * port and the connection's. The tab answers with its attach result once the user allowed it and it attached.
	 */
	async connectTab(post: (message: unknown, transfer: Transferable[]) => void, features: readonly string[]): Promise<void> {
		const github = await sessionOf(this.provision);
		const share = this.newShare();
		const port = this.open(features, ["partition"]);
		const config = wireConfig(this.provision);
		post({ type: MESSAGES.attach, version: PROTOCOL, ...(github !== undefined ? { github: wireGitHub(github) } : {}), ...(Object.keys(config).length ? { provision: config } : {}) }, [share, port]);
	}

	/** A frame that just loaded: its connection, the provision given, the pod shared or the start asked for. */
	async connect(post: (message: unknown, transfer: Transferable[]) => void, features: readonly string[]): Promise<void> {
		const port = this.open(features);
		post({ type: MESSAGES.embedConnect, version: PROTOCOL }, [port]);
		const config = wireConfig(this.provision);
		if (Object.keys(config).length) await this.request("config.apply", config);
		if (this.provision.github !== undefined) await this.sendGitHub();
		if (this.pod) {
			const share = this.pod.share({ allow: WEBDSH_ALLOW });
			this.share = share;
			await this.requestWith([share.port], "pod.attach");
		} else await this.request("start");
	}

	/** A new share of the page's pod (the earlier one revoked). */
	private newShare(): MessagePort {
		this.share?.revoke();
		const share = this.pod!.share({ allow: WEBDSH_ALLOW });
		this.share = share;
		return share.port;
	}

	async sendGitHub(session?: GitHubSession | null): Promise<void> {
		const s = session === undefined ? await sessionOf(this.provision) : session === null ? null : parseGitHubSession(session)!;
		if (s === undefined) return;
		await this.request("github.set", wireGitHub(s));
	}

	private async answer(message: Message): Promise<unknown> {
		if (message.method === "credentials.get") {
			const name = message.params?.[0];
			const source = typeof name === "string" && this.provision.credentials && Object.hasOwn(this.provision.credentials, name) ? this.provision.credentials[name] : undefined;
			if (source === undefined) return null;
			const value = typeof source === "function" ? await source() : source;
			return typeof value === "string" && value ? value : null;
		}
		throw new EmbedError("unknown method " + String(message.method), "ENOSYS");
	}

	private receive(message: Message): void {
		if (message.method !== undefined && message.id !== undefined) {
			const id = message.id;
			this.answer(message).then(
				(result) => this.port?.postMessage({ id, result: result ?? null }),
				(e: Error & { code?: string }) => this.port?.postMessage({ id, error: { message: e?.message ?? String(e), code: e?.code } }),
			);
		} else if (message.id !== undefined) {
			const p = this.pending.get(message.id);
			this.pending.delete(message.id);
			if (message.error) p?.reject(new EmbedError(message.error.message, message.error.code));
			else p?.resolve(message.result);
		} else if (message.event) this.emit(message.event, message.data);
	}

	request(method: string, ...params: unknown[]): Promise<any> {
		return this.requestWith([], method, ...params);
	}

	private requestWith(transfer: Transferable[], method: string, ...params: unknown[]): Promise<any> {
		const port = this.port;
		if (!port) return Promise.reject(new EmbedError("WebDSH is not connected"));
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			port.postMessage({ id, method, params }, transfer);
		});
	}

	/** Ends this connection (`revoke`: the pod's share too). */
	close(revoke = true): void {
		for (const p of this.pending.values()) p.reject(new EmbedError("WebDSH loaded again"));
		this.pending.clear();
		this.port?.close();
		this.port = undefined;
		if (revoke) {
			this.share?.revoke();
			this.share = undefined;
		}
	}
}

/**
 * The URL of WebDSH's frame in this page: on this site's partition of WebDSH (`https://<key>-dsh.webpodapps.top`, as
 * the deployment at `origin` says: its `/_partitions`), which takes its connection from a page of this origin only.
 */
export async function embedUrl(options: { origin?: string; pod?: SharedPod | string } = {}): Promise<string> {
	const url = new URL("/", await sitePartition(new URL(options.origin ?? DEFAULT_ORIGIN).origin));
	url.searchParams.set("embed", "1");
	// (attach=1: on the page's pod, which it waits for; provision=1: on a pod of its own, once the page said start)
	if (typeof options.pod === "object") url.searchParams.set("attach", "1");
	else {
		url.searchParams.set("provision", "1");
		if (options.pod !== undefined) url.searchParams.set("pod", options.pod);
	}
	return url.href;
}

/**
 * Replaces `element` (or the element of that id) with an iframe of WebDSH, and resolves once it is connected and has
 * what it was given (the Client boots after: `ready`).
 */
export async function embed(element: HTMLElement | string, options: EmbedOptions = {}): Promise<WebDSH> {
	const target = typeof element === "string" ? document.getElementById(element) : element;
	if (!target) throw new EmbedError("no element " + String(element));
	if (typeof options.pod === "string" && !/^[\w.-]{1,40}$/.test(options.pod)) throw new EmbedError("pod: a name of letters, digits, ., _ and - (up to 40)", "EINVAL");
	const src = await embedUrl(options);
	const origin = new URL(src).origin;
	const iframe = document.createElement("iframe");
	if (target.id) iframe.id = target.id;
	iframe.title = "WebDSH";
	iframe.allow = "cross-origin-isolated; clipboard-read; clipboard-write";
	// (the frame's request says this page's origin, whatever the page's own referrer policy: a frame whose embedding
	// page it cannot tell, where the browser has no ancestorOrigins, does not start)
	iframe.referrerPolicy = "origin";
	const size = (v: string | number | undefined, d: string) => (v === undefined ? d : typeof v === "number" ? v + "px" : v);
	iframe.style.cssText = "border:0;width:" + size(options.width, "100%") + ";height:" + size(options.height, "600px");
	iframe.src = src;
	const pod = typeof options.pod === "object" ? options.pod : undefined;
	const connection = new Connection(options, pod);
	let connected!: () => void, failed!: (e: Error) => void;
	const first = new Promise<void>((resolve, reject) => ((connected = resolve), (failed = reject)));
	const timer = setTimeout(() => failed(new EmbedError("WebDSH's frame did not answer (" + origin + ")", "ETIMEDOUT")), READY_TIMEOUT);
	const onMessage = (event: MessageEvent) => {
		if (event.source !== iframe.contentWindow || event.origin !== origin || event.data?.type !== MESSAGES.embedReady) return;
		const features = Array.isArray(event.data.features) ? (event.data.features as unknown[]).filter((f): f is string => typeof f === "string") : [];
		connection.connect((m, t) => iframe.contentWindow!.postMessage(m, origin, t), features).then(
			() => (clearTimeout(timer), connected()),
			(e: Error) => (clearTimeout(timer), failed(e)),
		);
	};
	addEventListener("message", onMessage);
	target.replaceWith(iframe);
	const close = () => {
		removeEventListener("message", onMessage);
		connection.close();
		iframe.remove();
	};
	try {
		await first;
	} catch (e) {
		close();
		throw e;
	}
	return {
		iframe,
		get ready() { return connection.ready; },
		on: (event, listener) => connection.on(event, listener),
		setGitHub: (session) => connection.sendGitHub(session),
		destroy: async (o = {}) => {
			if (o.deleteStorage && pod) throw new EmbedError("deleteStorage: the pod is this page's (dispose it)", "EINVAL");
			try {
				if (o.deleteStorage) await connection.request("destroy", { deleteStorage: true });
			} finally {
				close();
			}
		},
	};
}

/**
 * Opens WebDSH in a tab of its own on `pod`, a pod of this page, shared with `WEBDSH_ALLOW`. The tab is this site's
 * partition of WebDSH (`https://<key>-dsh.webpodapps.top`, as the deployment says: another site than WebDSH's own,
 * its own storage, apart from the user's WebDSH and other sites'),
 * which asks the user once before it attaches. The tab frames nothing (no previews in it), and `plugins` are Host
 * plugins only (`EINVAL` otherwise). Call it on a click (browsers open tabs on a user's gesture), from a page
 * whose Cross-Origin-Opener-Policy keeps its opener for the tab (not `same-origin`; in Chromium,
 * Document-Isolation-Policy isolates a page and keeps it). Resolves once WebDSH has attached; when the tab loads again,
 * it attaches again, on a new share.
 */
export async function openOnPod(pod: SharedPod, options: Provision & { origin?: string } = {}): Promise<PodTab> {
	const origin = new URL(options.origin ?? DEFAULT_ORIGIN).origin;
	// (opened before any await: the click's gesture lasts only so long)
	const tab = window.open("about:blank", "_blank");
	if (!tab) throw new EmbedError("the browser did not open a tab (openOnPod() needs a click)");
	let siteOrigin: string;
	try {
		siteOrigin = await sitePartition(origin);
	} catch (e) {
		tab.close();
		throw e;
	}
	tab.location.href = siteOrigin + "/?attach=1";
	const connection = new Connection(options, pod);
	let attached: ((error?: Error) => void) | undefined;
	const onMessage = (event: MessageEvent) => {
		if (event.source !== tab || event.origin !== siteOrigin) return;
		if (event.data?.type === MESSAGES.attachReady) {
			const features = Array.isArray(event.data.features) ? (event.data.features as unknown[]).filter((f): f is string => typeof f === "string") : [];
			connection.connectTab((m, t) => tab.postMessage(m, siteOrigin, t), features).catch((e: Error) => attached?.(e));
		} else if (event.data?.type === MESSAGES.attachResult) {
			attached?.(event.data.error ? new EmbedError(String(event.data.error), typeof event.data.code === "string" ? event.data.code : undefined) : undefined);
		}
	};
	const close = () => {
		removeEventListener("message", onMessage);
		connection.close();
	};
	addEventListener("message", onMessage);
	// (the user is asked first, the first time: no timeout while the tab is open)
	await new Promise<void>((resolve, reject) => {
		const poll = setInterval(() => tab.closed && attached?.(new EmbedError("the tab was closed", "ECANCELED")), 1000);
		attached = (error) => {
			attached = undefined;
			clearInterval(poll);
			if (error) {
				close();
				reject(error);
			} else resolve();
		};
	});
	return { on: (event, listener) => connection.on(event, listener), setGitHub: (session) => connection.sendGitHub(session), close };
}
