// The Client's carrier to the Host in the pod (docs/architecture.md, "The carrier"). The Host's HTTP routes: the
// service worker (public/webdsh-sw.js) hands the page each request of them, which this file sends with pod.fetch; its
// WebSockets (the Remote stream, /api/remote.mux): the Client's WebSocket factory, pod.net.webSocket. Both go with the
// pod's cookies (WebPod's cookie jar), which have the Host's session cookie once the page signed in with the Host's
// launch URL.
import type { Pod } from "@webpodjs/sdk";

/** Request headers the page's browser adds that are not the Client's to send: the Host answers as to its own page. */
const DROP_REQUEST = /^(?:host|origin|referer|cookie|connection|content-length|accept-encoding|sec-.*)$/i;
/** Response headers that describe the pod's connection, not the response the page gets. */
const DROP_RESPONSE = /^(?:set-cookie|content-encoding|content-length|transfer-encoding|connection|keep-alive|te|trailer|upgrade)$/i;

/** The pod's WebSocket client (WebPod's pod.net.webSocket), as the Client's ConnectionWebSocket factory takes it. */
type PodWebSocketFactory = (url: string) => WebSocket;

const connected = Promise.withResolvers<void>();
/** The Client's first connection to the Host: its first WebSocket's first message (the Host's answer to the Client). */
export const clientConnected = connected.promise;

/** The pod's WebSocket client. */
export function podWebSocketFactory(pod: Pod): PodWebSocketFactory {
	return (url) => {
		const ws = pod.net.webSocket(url);
		ws.addEventListener("message", () => connected.resolve(), { once: true });
		return ws;
	};
}

/**
 * Signs in to the Host with its launch URL (`<origin>/?token=...`): the Host answers with its session cookie, which
 * the pod's cookie jar keeps for the Host's origin.
 */
export async function signIn(pod: Pod, launchUrl: string): Promise<void> {
	const r = await pod.fetch(launchUrl, { redirect: "manual" });
	await r.body?.cancel();
	if (r.status !== 303) throw new Error("the Host refused its launch URL: HTTP " + r.status);
}

interface ForwardMessage {
	type: "webdsh-fetch";
	url: string;
	method: string;
	headers: [string, string][];
	body: ArrayBuffer | null;
}

/** The service worker's port for one request: its answer goes there, head, data and end. */
type Reply = { t: "head"; status: number; statusText: string; headers: [string, string][]; nullBody: boolean } | { t: "data"; chunk: ArrayBuffer } | { t: "end" } | { t: "error"; message: string };

/** Answers one request the service worker handed over, with the Host's response. */
async function answer(pod: Pod, hostOrigin: string, m: ForwardMessage, port: MessagePort): Promise<void> {
	const abort = new AbortController();
	let cancelled = false;
	port.onmessage = ({ data }) => { if (data?.t === "cancel") { cancelled = true; abort.abort(); } };
	const send = (reply: Reply, transfer: Transferable[] = []) => { if (!cancelled) port.postMessage(reply, transfer); };
	try {
		const headers: [string, string][] = m.headers.filter(([name]) => !DROP_REQUEST.test(name));
		const r = await pod.fetch(new URL(m.url, hostOrigin).href, { method: m.method, headers, body: m.body, redirect: "manual", signal: abort.signal });
		const out: [string, string][] = [];
		r.headers.forEach((value, name) => { if (!DROP_RESPONSE.test(name)) out.push([name, value]); });
		send({ t: "head", status: r.status, statusText: r.statusText, headers: out, nullBody: r.body === null });
		if (r.body) {
			const reader = r.body.getReader();
			for (;;) {
				const { value, done } = await reader.read();
				if (done || cancelled) break;
				const chunk = value.byteOffset === 0 && value.byteLength === value.buffer.byteLength ? (value.buffer as ArrayBuffer) : value.slice().buffer;
				send({ t: "data", chunk }, [chunk]);
			}
			if (cancelled) await reader.cancel().catch(() => {});
		}
		send({ t: "end" });
	} catch (e) {
		send({ t: "error", message: (e as Error)?.message ?? String(e) });
	} finally {
		if (cancelled) port.close();
	}
}

const SW_URL = new URL("webdsh-sw.js", document.baseURI).href;

/**
 * Registers the service worker and answers the requests it hands over, once the pod's Host is up (`host`); resolves
 * once it controls the page (its first load included: it claims the page when it activates, or when asked).
 */
export async function installCarrier(host: Promise<{ pod: Pod; origin: string }>): Promise<void> {
	if (!("serviceWorker" in navigator)) throw new Error("this browser has no service workers (a private window of Firefox?): WebDSH needs them");
	navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
		const m = event.data as ForwardMessage | undefined;
		if (m?.type !== "webdsh-fetch" || !event.ports[0]) return;
		const port = event.ports[0];
		host.then(({ pod, origin }) => answer(pod, origin, m, port), (e) => port.postMessage({ t: "error", message: "the Host did not start: " + ((e as Error)?.message ?? String(e)) } satisfies Reply));
	});
	const controlled = new Promise<void>((resolve) => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
	navigator.serviceWorker.startMessages();
	await navigator.serviceWorker.register(SW_URL, { scope: "./" });
	if (navigator.serviceWorker.controller) return;
	// A page loaded past the service worker while it is active already (a hard reload; in Firefox, at times, a new tab):
	// no activation claims it, so it would wait for ever. The worker claims it when asked.
	(await navigator.serviceWorker.ready).active?.postMessage({ type: "webdsh-claim" });
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([controlled, new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error("the service worker does not control this page (asked " + CLAIM_TIMEOUT_MS / 1000 + " s ago)")), CLAIM_TIMEOUT_MS);
	})]).finally(() => clearTimeout(timer));
}

/** How long a page waits for the service worker it asked to claim it. */
const CLAIM_TIMEOUT_MS = 10_000;
