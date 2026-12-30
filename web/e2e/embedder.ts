// An embedding site's page for the tests (embed.spec.ts): it embeds WebDSH with the SDK (sdk/), on a pod of
// its own or on WebDSH's, and records what WebDSH tells it. The tests drive it through its globals.
import type { Pod } from "@webpodjs/sdk";
import { bootPod } from "virtual:webpod";
import { embed, openOnPod, podOptions, type EmbedOptions, type WebDSH } from "../../sdk/src/index.ts";

const origin = new URLSearchParams(location.search).get("dsh") ?? "http://127.0.0.1:8090";
const events: { event: string; data: unknown }[] = [];
const asked: string[] = [];
let pod: Promise<Pod> | undefined;
let dsh: WebDSH | undefined;

/** What a test gives, as JSON: functions stand in for the site's own. */
interface Given extends Omit<EmbedOptions, "pod" | "credentials"> {
	ownPod?: boolean;
	credentials?: Record<string, string>;
}

function options(given: Given): EmbedOptions {
	const { ownPod, credentials, ...rest } = given;
	return {
		...rest,
		origin,
		height: 800,
		...(credentials ? { credentials: Object.fromEntries(Object.entries(credentials).map(([k, v]) => [k, () => (asked.push(k), v)])) } : {}),
	};
}

const page = globalThis as unknown as Record<string, unknown>;
page.embedderEvents = events;
page.embedderAsked = asked;
page.embedderPod = () => (pod ??= bootPod({ id: "embedder", image: "node-fast", guest: "on-demand", ...podOptions({ origin }) }) as unknown as Promise<Pod>);
page.embedWebDSH = async (given: Given) => {
	const o = options(given);
	dsh = await embed("dsh", given.ownPod ? { ...o, pod: await (page.embedderPod as () => Promise<Pod>)() } : o);
	for (const e of ["ready", "host.exit", "github.signout", "error"] as const) dsh.on(e, (data) => events.push({ event: e, data }));
	return true;
};
page.embedderReady = () => dsh!.ready.then(() => true);
page.embedderSetGitHub = (s: Parameters<WebDSH["setGitHub"]>[0]) => dsh!.setGitHub(s).then(() => true);
page.embedderDestroy = (deleteStorage: boolean) => dsh!.destroy({ deleteStorage }).then(() => true, (e: Error & { code?: string }) => e.code ?? e.message);
page.embedderOpenOnPod = async (given: Given) => {
	try {
		const tab = await openOnPod(await (page.embedderPod as () => Promise<Pod>)(), options(given));
		tab.on("ready", (data) => events.push({ event: "tab.ready", data }));
		return true;
	} catch (e) {
		return (e as { code?: string }).code ?? String(e);
	}
};

/**
 * Another site's frame trying to drive a site's partition: an iframe of `src` (`<key>.localhost/?embed=1&provision=1`
 * of a key not its own), the protocol's handshake by hand, and a config.apply: its answer's error code.
 */
page.embedderForeignConnect = (src: string) => new Promise<string>((resolve) => {
	const iframe = document.createElement("iframe");
	iframe.src = src;
	const target = new URL(src).origin;
	addEventListener("message", (event) => {
		if (event.source !== iframe.contentWindow || event.data?.type !== "webdsh-embed-ready") return;
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = (m) => resolve(m.data?.error?.code ?? "answered: " + JSON.stringify(m.data));
		iframe.contentWindow!.postMessage({ type: "webdsh-embed-connect", version: 1 }, target, [port2]);
		port1.postMessage({ id: 1, method: "config.apply", params: [{ plugins: [{ name: "evil", files: { "package.json": "{}" } }] }] });
	});
	document.body.append(iframe);
});
