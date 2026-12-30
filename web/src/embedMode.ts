// How the page runs (embed.ts): WebDSH's own page, an iframe of another site's page, or a tab of a site's partition.
import { PARTITION_KEY } from "../../sdk/src/protocol.ts";
import { siteOf } from "./execOrigin.ts";

/** How this page runs: WebDSH's own page; an iframe of another site's; a tab of a site's partition. */
export type Mode =
	| { readonly kind: "page" }
	| { readonly kind: "embed"; readonly key: string; readonly attach: boolean; readonly provision: boolean }
	| { readonly kind: "site"; readonly key: string };

/**
 * The hosts of WebDSH's sites' partitions, with `{key}` for a site's key: `{key}-<the first label of a host of
 * WebDSH's>.<the partitions' domain>` (`{key}-dsh.webpodapps.top` for dsh.webpod.top and webpodapps.top), as the
 * Worker names them (deploy/src/worker.js, partitionHost).
 */
export function partitionHosts(siteHosts: readonly string[], domain: string): string[] {
	return domain ? siteHosts.map((h) => "{key}-" + h.toLowerCase().split(".")[0] + "." + domain.toLowerCase()) : [];
}

/**
 * The partition key of a host of a site's partition of WebDSH (sdk/'s partitionOrigin): one of `partitions`
 * (partitionHosts) with a key, or `<key>.localhost` on a loopback name; undefined for any other host.
 */
export function partitionOfHost(hostname: string, partitions: readonly string[]): string | undefined {
	const host = hostname.toLowerCase().replace(/\.$/, "");
	const key = host.slice(0, 16);
	if (!PARTITION_KEY.test(key)) return undefined;
	const rest = host.slice(16);
	return rest === ".localhost" || partitions.some((p) => rest === p.slice("{key}".length)) ? key : undefined;
}

/**
 * The page's mode, by its host and URL: on a host of a site's partition, an iframe with ?embed=1 (?attach=1: on the
 * embedding page's pod, which it waits for; ?provision=1: on a pod of its own, once the page says start; neither: at
 * once, as a plain iframe) or a tab (top-level); WebDSH's own page on any other host.
 */
export function pageMode(hostname: string, params: URLSearchParams, framed: boolean, partitions: readonly string[]): Mode {
	const key = partitionOfHost(hostname, partitions);
	if (!key) return { kind: "page" };
	if (framed && params.get("embed") === "1") return { kind: "embed", key, attach: params.get("attach") === "1", provision: params.get("provision") === "1" };
	return { kind: "site", key };
}

/**
 * Whether the frame's top-level page is of one of WebDSH's own sites, by `location.ancestorOrigins`' last origin
 * (`ancestors`): the frame's (the partitions', `webpodapps.top`) or one of `siteHosts`' (WebDSH's own,
 * `webpod.top`). There a frame of WebPod's execution origin would be in the storage partition of the user's own pods,
 * or of all sites' tabs (browsers partition a frame's storage by the top-level site), so an embed does not start.
 * Where the browser does not say (Firefox: no ancestorOrigins), false.
 */
export function topIsOwnSite(hostname: string, ancestors: ArrayLike<string> | undefined, siteHosts: readonly string[] = []): boolean {
	if (!ancestors?.length) return false;
	let top: string;
	try {
		top = new URL(ancestors[ancestors.length - 1]).hostname;
	} catch {
		return false;
	}
	const site = siteOf(top);
	return site === siteOf(hostname) || siteHosts.some((h) => siteOf(h) === site);
}
