// WebDSH embedded in another site's page (docs/embedding.md): in an iframe of it (?embed=1) or in a tab it opened,
// both on that site's partition of WebDSH (<key>-dsh.webpodapps.top: an origin, and so storage, of its own, on
// another site than WebDSH's own). The page that
// embeds WebDSH drives it over a MessagePort: what it gives (its pod, a GitHub session, a profile, plugins,
// credentials), and what WebDSH tells it. Only a page of the site whose key the host has may: the parent of the frame
// (and the frame's parent is what the browser says it is), or the opener of the tab. Everything WebDSH keeps there is
// that site's: its own pods and credentials are named after the key too.
import { EmbedError, FEATURES, MESSAGES, parseGitHubSession, partitionKey, PROTOCOL } from "../../sdk/src/protocol.ts";
import { pageMode, partitionHosts, topIsOwnSite, type Mode } from "./embedMode";
import { parseProvision, type Provision } from "./provisionConfig";

export type { Mode } from "./embedMode";

/** This page's mode. */
export const mode: Mode = pageMode(location.hostname, new URLSearchParams(location.search), window.top !== window, partitionHosts(__WEBDSH_SITE_HOSTS__, __WEBDSH_PARTITION_DOMAIN__));

/**
 * The frame's top-level origin as far as it is known: `location.ancestorOrigins`' last (Chromium, Safari); where the
 * browser does not say (Firefox), its parent's (`parent`: the connection's, or the referrer's) when the parent is the
 * top; undefined otherwise.
 */
function topOrigin(parent: string | undefined): string | undefined {
	const ancestors = location.ancestorOrigins;
	if (ancestors?.length) return ancestors[ancestors.length - 1];
	return window.parent === window.top ? parent : undefined;
}

/**
 * Whether the frame may start under `parent`: its top-level page is known (embedMode.ts, topIsOwnSite) and of none of
 * WebDSH's own sites (webpod.top, the partitions' webpodapps.top). An unknown top (a frame in a frame, where the
 * browser does not say) is refused too.
 */
function topAllowed(parent: string | undefined): boolean {
	const top = topOrigin(parent);
	if (!top || top === "null") {
		console.error("[webdsh] the page that embeds this frame is not known: it does not start");
		return false;
	}
	if (topIsOwnSite(location.hostname, [top], __WEBDSH_SITE_HOSTS__)) {
		console.error("[webdsh] embedded in a page of WebDSH's own sites (" + top + "): it does not start there");
		return false;
	}
	return true;
}

/**
 * Whether `origin` is the parent's as the browser says it (`location.ancestorOrigins[0]`: Chromium, Safari), where
 * it says; and whether it is the site of partition `key`.
 */
async function isPartitionParent(origin: string, key: string): Promise<boolean> {
	const ancestors = location.ancestorOrigins;
	if (ancestors?.length && ancestors[0] !== origin) return false;
	return (await partitionKey(origin)) === key;
}

/**
 * Whether a plain iframe (no SDK) may start at once: its parent is the site of partition `key`, as the browser says
 * (`location.ancestorOrigins[0]`) or, where it does not, the referrer.
 */
export async function plainParentIsPartition(key: string): Promise<boolean> {
	const ancestors = location.ancestorOrigins;
	let parent: string;
	try {
		// (no referrer, or an opaque one: not known, so no start)
		parent = ancestors?.length ? ancestors[0] : new URL(document.referrer).origin;
	} catch {
		return false;
	}
	if (parent === "null" || !topAllowed(parent)) return false;
	return (await partitionKey(parent)) === key;
}

/** What the embedding page asked WebDSH to start with. */
export interface Start {
	readonly provision: Provision;
	/** A share of the embedding page's pod (Pod.attach); none: WebDSH boots a pod of its own. */
	readonly podPort?: MessagePort;
}

type Message = { id?: number; method?: string; params?: unknown[]; result?: unknown; error?: { message: string; code?: string }; event?: string; data?: unknown };
type Handler = (params: unknown[], ports: readonly MessagePort[]) => unknown;

/**
 * The connection to the page that embeds WebDSH. It answers the page's requests (config.apply, github.set, pod.attach,
 * start, destroy), asks it for credentials (credentials.get), and tells it events (ready, host.exit, github.signout,
 * error).
 */
export class EmbedSession {
	/** The embedding page's origin (the peer of the port). */
	readonly origin: string;
	/** Resolves with what WebDSH starts with once the page asked it to start (pod.attach, start). */
	readonly started: Promise<Start>;
	private port: MessagePort | undefined;
	private provision: Provision = { plugins: [], credentials: [] };
	private nextId = 1;
	private readonly pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
	private readonly githubListeners = new Set<(session: ReturnType<typeof parseGitHubSession>) => void>();
	private start!: (s: Start) => void;
	private isStarted = false;
	private attached = Promise.withResolvers<void>();
	private provisioned = Promise.withResolvers<void>();
	/** The session the page gave last: undefined while it gave none. */
	github: ReturnType<typeof parseGitHubSession>;
	/** Called on destroy({ deleteStorage: true }). */
	onDeleteStorage: (() => Promise<void>) | undefined;
	/** Waits before the page's start is taken (a site's partition asks the user first). */
	private readonly gate: ((origin: string) => Promise<void>) | undefined;

	constructor(origin: string, gate?: (origin: string) => Promise<void>) {
		this.origin = origin;
		this.gate = gate;
		this.started = new Promise((resolve) => (this.start = resolve));
		this.attached.promise.catch(() => {});
		this.provisioned.promise.catch(() => {});
	}

	/** Takes the port the page gave. */
	connect(port: MessagePort): void {
		this.port?.close();
		this.port = port;
		port.onmessage = (event) => this.receive(event.data as Message, event.ports);
	}

	/**
	 * A tab's attach message: what it gives (checked), then the user's consent, then the share of the opener's pod.
	 * Resolves once attached.
	 */
	async attachFrom(data: { provision?: unknown; github?: unknown }, sharePort: MessagePort): Promise<void> {
		this.provision = parseProvision(data.provision ?? {});
		const github = "github" in data ? parseGitHubSession(data.github === undefined ? null : data.github) : undefined;
		await this.gate?.(this.origin);
		// (what the site gives is taken once the user allowed it)
		if (github !== undefined) this.handlers["github.set"]([github], []);
		this.begin(sharePort);
		await this.attached.promise;
	}

	/** Resolves once the page's pod is attached. */
	get attachDone(): Promise<void> {
		return this.attached.promise;
	}

	/** Resolves once what the page gave is in the pod (its profile, its plugins), before the Host starts. */
	get provisionDone(): Promise<void> {
		return this.provisioned.promise;
	}

	/** What the page gave is in the pod (or could not be: a plugin refused, a download failed). */
	settleProvision(error?: unknown): void {
		if (error) this.provisioned.reject(error);
		else this.provisioned.resolve();
	}

	/** The attach of the page's pod is done (or failed): pod.attach's answer. */
	settleAttach(error?: unknown): void {
		if (error) this.attached.reject(error);
		else this.attached.resolve();
	}

	onGitHub(listener: (session: ReturnType<typeof parseGitHubSession>) => void): () => void {
		this.githubListeners.add(listener);
		return () => void this.githubListeners.delete(listener);
	}

	emit(event: string, data: Record<string, unknown> = {}): void {
		this.port?.postMessage({ event, data });
	}

	/** Asks the page. */
	request(method: string, ...params: unknown[]): Promise<unknown> {
		const port = this.port;
		if (!port) return Promise.reject(new EmbedError("the embedding page is not connected"));
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			port.postMessage({ id, method, params });
		});
	}

	private begin(podPort?: MessagePort): void {
		if (this.isStarted) throw new EmbedError("WebDSH has started already", "EBUSY");
		this.isStarted = true;
		this.start({ provision: this.provision, ...(podPort ? { podPort } : {}) });
	}

	private readonly handlers: Record<string, Handler> = {
		"config.apply": ([config]) => {
			if (this.isStarted) throw new EmbedError("config.apply: WebDSH has started already", "EBUSY");
			this.provision = parseProvision(config);
			return null;
		},
		"github.set": ([session]) => {
			const s = parseGitHubSession(session === undefined ? null : session);
			this.github = s;
			for (const l of this.githubListeners) l(s);
			return null;
		},
		"pod.attach": async (_params, ports) => {
			if (!ports[0]) throw new EmbedError("pod.attach: no port", "EINVAL");
			this.begin(ports[0]);
			await this.attached.promise;
			return null;
		},
		start: () => {
			this.begin();
			return null;
		},
		destroy: async ([options]) => {
			if ((options as { deleteStorage?: unknown } | undefined)?.deleteStorage === true) {
				if (!this.onDeleteStorage) throw new EmbedError("deleteStorage: the pod is the embedding page's", "EINVAL");
				await this.onDeleteStorage();
			}
			return null;
		},
	};

	private receive(message: Message, ports: readonly MessagePort[]): void {
		if (message.method !== undefined && message.id !== undefined) {
			const id = message.id;
			const handler = Object.hasOwn(this.handlers, message.method) ? this.handlers[message.method] : undefined;
			Promise.resolve()
				.then(() => {
					if (!handler) throw new EmbedError("unknown method " + message.method, "ENOSYS");
					return handler(Array.isArray(message.params) ? message.params : [], ports);
				})
				.then(
					(result) => this.port?.postMessage({ id, result: result ?? null }),
					(e: Error & { code?: string }) => this.port?.postMessage({ id, error: { message: e?.message ?? String(e), ...(e?.code ? { code: e.code } : {}) } }),
				);
		} else if (message.id !== undefined) {
			const p = this.pending.get(message.id);
			this.pending.delete(message.id);
			if (message.error) p?.reject(new EmbedError(message.error.message, message.error.code));
			else p?.resolve(message.result);
		}
	}
}

/** The features this page's ready message lists. */
const features = [...FEATURES];

/** Answers every request on a port with an error: a connection refused. */
function refuse(port: MessagePort, error: EmbedError): void {
	port.onmessage = (event) => {
		const id = (event.data as Message)?.id;
		if (id !== undefined) port.postMessage({ id, error: { message: error.message, code: error.code } });
	};
}

/**
 * In an iframe of partition `key`: says it is ready to its parent and resolves with the session once the parent gave
 * its port (each load: the parent connects again), from the site of that partition only (and the parent the browser
 * says the frame has, where it says). Another page's connection is refused (EACCES): a frame of another site in that
 * site's page cannot drive its partition.
 */
export function connectParent(key: string): Promise<EmbedSession> {
	return new Promise((resolve) => {
		addEventListener("message", async function onConnect(event) {
			if (event.source !== window.parent || event.data?.type !== MESSAGES.embedConnect || !event.ports[0]) return;
			const port = event.ports[0];
			if (!topAllowed(event.origin)) {
				refuse(port, new EmbedError("WebDSH does not start under a page of its own sites, nor under one it does not know", "EACCES"));
				return;
			}
			if (!(await isPartitionParent(event.origin, key))) {
				console.error("[webdsh] " + event.origin + " is not this partition's site: its connection is refused");
				refuse(port, new EmbedError(event.origin + " is not this partition's site", "EACCES"));
				return;
			}
			removeEventListener("message", onConnect);
			const session = new EmbedSession(event.origin);
			session.connect(port);
			resolve(session);
		});
		// (nothing secret in it: the parent's origin is not known yet)
		window.parent.postMessage({ type: MESSAGES.embedReady, version: PROTOCOL, features }, "*");
	});
}

/**
 * In a tab of a site's partition: says it is ready to its opener and resolves with the session of its attach message,
 * from that site only (its origin's partition key must be this host's). The message carries what the site gives and
 * the share of its pod (its first port), and the connection's port (its second: credentials, events). `gate` runs
 * before the share is taken: the user's consent. The attach result comes once the site's pod has what it gave.
 */
export function connectOpener(key: string, gate: (origin: string) => Promise<void>): Promise<EmbedSession> {
	const opener = window.opener as Window | null;
	if (!opener) return Promise.reject(new EmbedError("this tab has no opener: a site opens it with the SDK's openOnPod", "EACCES"));
	return new Promise((resolve) => {
		addEventListener("message", async function onAttach(event) {
			if (event.source !== opener || event.data?.type !== MESSAGES.attach || !event.ports[0]) return;
			const reply = (error?: Error & { code?: string }) => opener.postMessage({ type: MESSAGES.attachResult, ...(error ? { error: error.message ?? String(error), ...(error.code ? { code: error.code } : {}) } : {}) }, event.origin);
			if ((await partitionKey(event.origin)) !== key) {
				reply(new EmbedError(event.origin + " is not this partition's site", "EACCES"));
				return;
			}
			removeEventListener("message", onAttach);
			const session = new EmbedSession(event.origin, gate);
			if (event.ports[1]) session.connect(event.ports[1]);
			// (answered once attached and what the site gave is in its pod: a plugin refused there is the attach's error)
			session.attachFrom(event.data, event.ports[0]).then(() => session.provisionDone).then(() => reply(), reply);
			resolve(session);
		});
		opener.postMessage({ type: MESSAGES.attachReady, version: PROTOCOL, features }, "*");
	});
}
