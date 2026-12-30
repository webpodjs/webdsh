// How the page runs (embed.ts): WebDSH's own page, an iframe of another site's page, or a tab of a site's partition.
import { PARTITION_KEY } from "../../sdk/src/protocol.ts";

/** How this page runs: WebDSH's own page; an iframe of another site's; a tab of a site's partition. */
export type Mode =
	| { readonly kind: "page" }
	| { readonly kind: "embed"; readonly embedder: string; readonly attach: boolean; readonly provision: boolean }
	| { readonly kind: "site"; readonly key: string };

/**
 * A host of a site's partition of WebDSH: its first label the site's key and WebDSH's (`<key>-dsh.webpod.top`), or, on
 * a loopback name, the key's (`<key>.localhost`): sdk/'s partitionOrigin.
 */
const SITE_HOST = /^([0-9a-f]{16})(?:-[a-z0-9-]+\.|\.localhost$)/;

/**
 * The page's mode, by its host and URL: a site's partition by its host; an iframe with ?embed=1 (?attach=1: on the
 * embedding page's pod, which it waits for; ?provision=1: on a pod of its own, once the page says start; neither: at
 * once, as a plain iframe); WebDSH's own page otherwise (?embed=1 in a tab of its own is that too).
 */
export function pageMode(hostname: string, params: URLSearchParams, framed: boolean, embedder: string): Mode {
	const site = SITE_HOST.exec(hostname.toLowerCase());
	if (site && PARTITION_KEY.test(site[1])) return { kind: "site", key: site[1] };
	if (params.get("embed") === "1" && framed) return { kind: "embed", embedder, attach: params.get("attach") === "1", provision: params.get("provision") === "1" };
	return { kind: "page" };
}

