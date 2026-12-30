// How the page runs (embed.ts): WebDSH's own page, an iframe of another site's page, or a tab of a site's partition.
import { PARTITION_KEY } from "../../sdk/src/protocol.ts";
import { siteOf } from "./execOrigin.ts";

/** How this page runs: WebDSH's own page; an iframe of another site's; a tab of a site's partition. */
export type Mode =
	| { readonly kind: "page" }
	| { readonly kind: "embed"; readonly key: string; readonly attach: boolean; readonly provision: boolean }
	| { readonly kind: "site"; readonly key: string };

/**
 * The partition key of a host of a site's partition of WebDSH (sdk/'s partitionOrigin): `<key>-<a host of WebDSH's>`
 * (`siteHosts`: the build's, `dsh.webpod.top`...), or `<key>.localhost` on a loopback name; undefined for any
 * other host.
 */
export function partitionOfHost(hostname: string, siteHosts: readonly string[]): string | undefined {
	const host = hostname.toLowerCase().replace(/\.$/, "");
	const key = host.slice(0, 16);
	if (!PARTITION_KEY.test(key)) return undefined;
	const rest = host.slice(16);
	return rest === ".localhost" || siteHosts.some((h) => rest === "-" + h.toLowerCase()) ? key : undefined;
}

/**
 * The page's mode, by its host and URL: on a host of a site's partition, an iframe with ?embed=1 (?attach=1: on the
 * embedding page's pod, which it waits for; ?provision=1: on a pod of its own, once the page says start; neither: at
 * once, as a plain iframe) or a tab (top-level); WebDSH's own page on any other host.
 */
export function pageMode(hostname: string, params: URLSearchParams, framed: boolean, siteHosts: readonly string[]): Mode {
	const key = partitionOfHost(hostname, siteHosts);
	if (!key) return { kind: "page" };
	if (framed && params.get("embed") === "1") return { kind: "embed", key, attach: params.get("attach") === "1", provision: params.get("provision") === "1" };
	return { kind: "site", key };
}

/**
 * Whether the frame's top-level page is of the frame's own site (`webpod.top` for `<key>-dsh.webpod.top`), by
 * `location.ancestorOrigins`' last origin (`ancestors`): there, a frame of WebPod's execution origin would be in the
 * storage partition of the user's own pods (browsers partition a frame's storage by the top-level site), so an embed
 * does not start. Where the browser does not say (Firefox: no ancestorOrigins), false.
 */
export function topIsOwnSite(hostname: string, ancestors: ArrayLike<string> | undefined): boolean {
	if (!ancestors?.length) return false;
	let top: string;
	try {
		top = new URL(ancestors[ancestors.length - 1]).hostname;
	} catch {
		return false;
	}
	return siteOf(top) === siteOf(hostname);
}
