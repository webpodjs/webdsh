// The pod's default id, by the page's host. Every host of webpod.top's site (dsh.webpod.top, dsh-staging.webpod.top,
// code.webpod.top) has its pods in the same storage of the execution origin, which browsers partition by the top-level
// site: so production's pod is `webdsh`, and any other deployment's is its own (`webdsh-<its host's first label>`), or
// a staging build would boot production's pod and change its files. Locally (localhost, an IP address): `webdsh`.

export const PRODUCTION_HOST = "dsh.webpod.top";

/** The pod's id when the page's URL names none (?pod=). */
export function defaultPodId(hostname: string): string {
	const host = hostname.toLowerCase().replace(/\.$/, "");
	if (host === PRODUCTION_HOST || host === "localhost" || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return "webdsh";
	return "webdsh-" + (host.split(".")[0].replace(/[^a-z0-9-]/g, "") || "site");
}

/** A pod name an embedding page may give (?pod=): letters, digits, `.`, `_`, `-`; up to 40. */
const POD_NAME = /^[\w.-]{1,40}$/;

/**
 * A pod of WebDSH's own in an embedding site's partition: `embed-<its partition key>-<name>` (default name
 * `default`). Never one of WebDSH's own page (`webdsh`...), nor another site's, even in a browser that does not
 * partition a frame's storage by its site.
 */
export function embedPodId(key: string, name?: string | null): string {
	return "embed-" + key + "-" + (name && POD_NAME.test(name) ? name : "default");
}
