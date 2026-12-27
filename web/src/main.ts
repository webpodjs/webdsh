// The WebDSH page: DeepSeek Harness's web Client (its released web frontend, unchanged: index.html loads it after
// this module) with its Host in a pod (docs/architecture.md). The Client's boot waits at its gate
// (__DSH_BOOT_READY__, index.html) while the page boots the pod, starts the Host in it, connects the carrier and applies
// the Host's index injections; then the gate opens. What needs no Host (the Client's own code and styles) loads
// meanwhile.
import { applyIndexInjections } from "@deepseek-ai/dsh-client-web/injections";
import type { Pod } from "@webpodjs/sdk";
import { bootPod } from "virtual:webpod";
import { installCarrier, podWebSocketFactory, signIn } from "./carrier";
import { askForApiKey, vault } from "./credentials";
import { DEFAULT_PROFILE, HOST_ORIGIN, hostInjections, startHost } from "./host";
import { addHostTree } from "./hostTree";
import { defaultPodId } from "./podId";
import { execution } from "./pods";
import { isStaleBuild, showReloadPrompt } from "./stale";

const params = new URL(location.href).searchParams;
const gate = (globalThis as { __DSH_BOOT_READY__?: PromiseWithResolvers<void> }).__DSH_BOOT_READY__ ??= Promise.withResolvers<void>();
void gate.promise.catch(() => {});
const log = (...args: unknown[]) => console.info("[webdsh]", ...args);
const t0 = performance.now();

/** The pod: host processes first (the Host is one); Linux when a command needs it (guest "on-demand"). */
const pod: Promise<Pod> = bootPod({
	id: params.get("pod") ?? defaultPodId(location.hostname),
	image: "node-fast",
	guest: "on-demand",
	hostExec: { node: true },
	waitFor: "host",
	...(execution.frame ? { executionOrigin: execution.frame } : {}),
});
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
 * What the page's own code shares with WebDSH's Client plugins: the pod (docs/architecture.md, "The page's globals").
 */
(globalThis as { __WEBDSH__?: unknown }).__WEBDSH__ = { pod };

// The DeepSeek API key, asked for while the pod boots when none is stored (it needs no Host).
vault.then(askForApiKey).catch((e) => console.error("[webdsh] sign-in:", e));

const host = (async () => {
	const p = await pod;
	const manifest = await addHostTree(p);
	const ready = await startHost(p, manifest, params.get("profile") ?? DEFAULT_PROFILE);
	await signIn(p, ready.url);
	return { pod: p, origin: HOST_ORIGIN, ready, injections: await hostInjections(p, ready) };
})();
host.catch(() => {});

async function boot(): Promise<void> {
	const carrier = installCarrier(host);
	const { pod: p, injections } = await host;
	(globalThis as { __DSH_TRANSPORT__?: unknown }).__DSH_TRANSPORT__ = {
		// The page owns the Host: it runs in the pod this page booted.
		ownsHost: true,
		streamBaseUrl: HOST_ORIGIN + "/",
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
}

boot().catch((e) => {
	console.error("[webdsh]", e);
	if (isStaleBuild(e)) showReloadPrompt();
	gate.reject(e);
});
// A chunk of the page's build that is gone (a deploy replaced it while this tab was open): the same.
addEventListener("vite:preloadError", (e) => {
	e.preventDefault();
	console.error("[webdsh]", (e as Event & { payload?: unknown }).payload);
	showReloadPrompt();
});
