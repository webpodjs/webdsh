// The WebDSH page: DeepSeek Harness's web Client (its released web frontend, unchanged: index.html loads it after
// this module) with its Host in a pod (docs/architecture.md). The Client's boot waits at its gate
// (__DSH_BOOT_READY__, index.html) while the page boots the pod, starts the Host in it, connects the carrier and applies
// the Host's index injections; then the gate opens. What needs no Host (the Client's own code and styles) loads
// meanwhile.
import { applyIndexInjections } from "@deepseek-ai/dsh-client-web/injections";
import { Pod } from "@webpodjs/sdk";
import { bootPod } from "virtual:webpod";
import { clientConnected, installCarrier, podWebSocketFactory, signIn } from "./carrier";
import { overlay, partition, useOverlay, vault, vaultDatabase } from "./credentials";
import { connectOpener, connectParent, mode, plainParentIsPartition, type EmbedSession, type Start } from "./embed";
import { askToAttach, showOnPodNotice } from "./embedUi";
import { ACCOUNT_RECORD, accountRecord, githubSession } from "./github";
import { DEFAULT_PROFILE, freeHostPort, HOST_HOME, hostInjections, hostOrigin, startHost } from "./host";
import { addHostTree, hostTreeComplete } from "./hostTree";
import { networkOptions } from "./network";
import { defaultPodId, embedPodId } from "./podId";
import { execution } from "./pods";
import { applyProvision, parseProvision } from "./provision";
import { hideReloadPrompt, isStaleBuild, showReloadPrompt } from "./stale";
import { preinstallTools, registerTools } from "./tools";

const params = new URL(location.href).searchParams;
const gate = (globalThis as { __DSH_BOOT_READY__?: PromiseWithResolvers<void> }).__DSH_BOOT_READY__ ??= Promise.withResolvers<void>();
void gate.promise.catch(() => {});
const log = (...args: unknown[]) => console.info("[webdsh]", ...args);
const t0 = performance.now();
/** After how long a start that has not opened the gate offers a reload. */
const SLOW_START_MS = 90_000;

/**
 * Embedded in another site's page (embed.ts): the connection to it. In an iframe, the parent's; in a tab of a site's
 * partition, the opener's, which the user allows first. None on WebDSH's own page.
 */
const session: Promise<EmbedSession> | undefined = mode.kind === "embed" ? connectParent(mode.key) : mode.kind === "site" ? connectOpener(mode.key, askToAttach) : undefined;
session?.catch((e) => console.error("[webdsh] embedding:", e));
/** The embedding page, once connected. */
let peer: EmbedSession | undefined;
void session?.then((s) => (peer = s), () => {});
/**
 * What WebDSH starts with, embedded: what the page gave once it said start (or gave its pod); in a plain iframe (no
 * ?attach=1 or ?provision=1, no SDK) of the partition's site, nothing, at once (in a frame of another site's, it
 * waits for a connection, which only the partition's site can make).
 */
const started: Promise<Start> | undefined = mode.kind === "embed" && !mode.attach && !mode.provision
	? plainParentIsPartition(mode.key).then((plain) => (plain ? { provision: parseProvision({}) } : session!.then((s) => s.started)))
	: session?.then((s) => s.started);

/**
 * The pod: host processes first (the Host is one); Linux when a command needs it (guest "on-demand"); git's remotes
 * through the site's CORS proxy (network.ts).
 */
const ownPod = (id: string): Promise<Pod> => bootPod({
	id,
	image: "node-fast",
	guest: "on-demand",
	hostExec: { node: true },
	waitFor: "host",
	...networkOptions(),
	...(execution.frame ? { executionOrigin: execution.frame } : {}),
});

/**
 * The embedding page's pod, through the share it gave: the Host runs there. It cannot be shared again from here
 * (Open in WebCode then copies the folder instead).
 */
async function attachedPod(s: EmbedSession, port: MessagePort): Promise<Pod> {
	try {
		const p = await Pod.attach(port);
		Object.defineProperty(p, "share", { value: undefined });
		s.settleAttach();
		return p;
	} catch (e) {
		s.settleAttach(e);
		throw e;
	}
}

const pod: Promise<Pod> = (async () => {
	if (!started) return ownPod(params.get("pod") ?? defaultPodId(location.hostname));
	const { podPort } = await started;
	if (podPort) return attachedPod(await session!, podPort);
	if (mode.kind === "site") throw new Error("a tab of a site's partition runs on that site's pod only");
	// (a pod of WebDSH's own, in the embedding site's partition, named after it)
	const key = (await partition)!;
	void session?.then((s) => s.onDeleteStorage = async () => {
		await (await pod).dispose({ deleteStorage: true });
		(await vault).close();
		await new Promise((resolve) => Object.assign(indexedDB.deleteDatabase(vaultDatabase(key)), { onsuccess: resolve, onerror: resolve, onblocked: resolve }));
	}, () => {});
	return ownPod(embedPodId(key, params.get("pod")));
})();
pod.then((p) => {
	log("pod up after " + Math.round(performance.now() - t0) + " ms");
	// A command host processes cannot run (a native program, bash) is refused until Linux is up, which it boots: the
	// commands once it is run there.
	p.hostExec.on("needsguest", ({ argv, reason }) => {
		if (p.guestState !== "none") return;
		log("booting Linux for " + argv.join(" ") + " (" + reason + ")");
		void p.attachGuest().catch((e) => console.error("[webdsh] Linux:", e));
	});
}, () => {});

/**
 * What the page's own code shares with WebDSH's Client plugins: the pod, and the GitHub account's session for WebCode
 * (docs/architecture.md, "The page's globals").
 */
(globalThis as { __WEBDSH__?: unknown }).__WEBDSH__ = { pod, githubSession };

/**
 * What the embedding site provides, over the vault: the credentials it names (asked for each time the Host needs
 * them), the GitHub session it gives (a record in memory; signing out of it is said to the site). And a notice of
 * whose pod WebDSH runs on, where it is that site's.
 */
if (mode.kind !== "page") useOverlay({
	get provider() { return peer?.origin ?? "the site that embeds this page"; },
	fetchReference: (ref) => peer ? peer.request("credentials.get", ref).then((v) => (typeof v === "string" ? v : null), () => null) : Promise.resolve(null),
	onRecordWritten: (key, record) => { if (key === ACCOUNT_RECORD && record === null) peer?.emit("github.signout"); },
});
void session?.then((s) => {
	const github = (g: EmbedSession["github"]) => void overlay.then((o) => o?.provideRecord(ACCOUNT_RECORD, g === undefined ? undefined : g === null ? null : accountRecord(g)));
	s.onGitHub(github);
	if (s.github !== undefined) github(s.github);
}, () => {});
void started?.then(({ provision, podPort }) => {
	void overlay.then((o) => o?.provideReferences(provision.credentials));
	if (podPort) void session?.then((s) => showOnPodNotice(s.origin));
}, () => {});

/**
 * Another tab has the pod open: WebPod runs its host processes in that tab only (the tab that holds its workspace), and
 * this tab's $HOME is in memory. The Host cannot start here: the page says so, and reloads once that tab has closed
 * and this one has taken the pod over, so that it boots with the pod's own $HOME. It never resolves.
 */
async function openElsewhere(p: Pod): Promise<never> {
	log("the pod is open in another tab: " + p.hostExec.status.reason);
	showReloadPrompt("elsewhere");
	while (p.hostExec.status.node !== "on") await new Promise((resolve) => setTimeout(resolve, 1000));
	location.reload();
	return new Promise<never>(() => {});
}
const heldElsewhere = (p: Pod) => p.hostExec.status.node === "unavailable" && /another tab/.test(p.hostExec.status.reason ?? "");

const host = (async () => {
	const p = await pod;
	if (heldElsewhere(p)) await openElsewhere(p);
	registerTools(p);
	const manifest = await addHostTree(p);
	let profile = params.get("profile") ?? DEFAULT_PROFILE;
	let port: number | undefined;
	if (started) {
		// (the embedding page's profile, plugins and patch, written before the Host reads them)
		// (in a tab of a site's partition, Host plugins only: the tab runs none of the site's browser code)
		const provided = applyProvision(p, HOST_HOME, (await started).provision, DEFAULT_PROFILE, { hostOnly: mode.kind === "site" });
		void provided.then(() => session?.then((s) => s.settleProvision()), (e) => session?.then((s) => s.settleProvision(e)));
		profile = await provided;
		if (p.attached) port = await freeHostPort(p);
	}
	const ready = await startHost(p, manifest, profile, { port, onExit: () => peer?.emit("host.exit") });
	await signIn(p, ready.url);
	return { pod: p, origin: hostOrigin(ready.port), ready, injections: await hostInjections(p, ready) };
})();
host.catch(() => {});

async function boot(): Promise<void> {
	const carrier = installCarrier(host);
	const { pod: p, origin, injections } = await host;
	(globalThis as { __DSH_TRANSPORT__?: unknown }).__DSH_TRANSPORT__ = {
		// The page owns the Host: it runs in the pod this page booted (or attached to).
		ownsHost: true,
		streamBaseUrl: origin + "/",
		createWebSocket: podWebSocketFactory(p),
	};
	await carrier;
	await applyIndexInjections(injections as Parameters<typeof applyIndexInjections>[0], (src) => new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = src;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error("WebDSH: failed to load " + src));
		document.head.append(script);
	}));
	log("Client boot after " + Math.round(performance.now() - t0) + " ms");
	gate.resolve();
	// (once the Client has its connection to the Host and the Host has all its files: on a slow network the downloads,
	// which keep the pod's network busy, held up the start of that connection past its 15 s)
	void Promise.all([clientConnected, hostTreeComplete]).then(() => preinstallTools(p));
}

// A start that takes far longer than one does (a cold one included) offers a reload, and so does one that failed.
const slow = setTimeout(() => showReloadPrompt("slow"), SLOW_START_MS);
boot().then(() => {
	clearTimeout(slow);
	hideReloadPrompt();
	peer?.emit("ready");
}, (e) => {
	clearTimeout(slow);
	console.error("[webdsh]", e);
	peer?.emit("error", { message: (e as Error)?.message ?? String(e), ...((e as { code?: string })?.code ? { code: (e as { code: string }).code } : {}) });
	showReloadPrompt(isStaleBuild(e) ? "updated" : "failed");
	gate.reject(e);
});
// A stall of the page's main thread (a long task) holds up what the page answers for the pod, its WebSocket's pongs to
// the Host among them: said, for a connection to the Host that drops. (Not a hidden tab's timers, which browsers slow.)
const STALL_TICK_MS = 500, STALL_MS = 2000;
let tick = performance.now();
setInterval(() => {
	const now = performance.now(), late = now - tick - STALL_TICK_MS;
	tick = now;
	if (late > STALL_MS && document.visibilityState === "visible") log("the page's main thread stalled " + Math.round(late) + " ms");
}, STALL_TICK_MS);
addEventListener("visibilitychange", () => { tick = performance.now(); });
// A chunk of the page's build that is gone (a deploy replaced it while this tab was open): the same.
addEventListener("vite:preloadError", (e) => {
	e.preventDefault();
	console.error("[webdsh]", (e as Event & { payload?: unknown }).payload);
	showReloadPrompt();
});
