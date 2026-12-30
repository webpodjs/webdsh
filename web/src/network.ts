// The pod's network: git's remotes on github.com, gitlab.com and bitbucket.org go through the site's CORS proxy (/_proxy,
// deploy/src/proxy/), as WebPod's CORS proxy: their git endpoints send no CORS headers, and git (its remote helper, a
// host process) makes its requests with the browser's fetch(). Everything else goes as WebPod routes it by default.

/** The proxy's base URL (its protocol's <base>/v1/fetch); "off": none. */
const PROXY: string = import.meta.env.VITE_WEBDSH_PROXY ?? location.origin + "/_proxy";
/** The git hosts routed through it: the Worker's PROXY_GIT_HOSTS. */
const GIT_HOSTS: string[] = (import.meta.env.VITE_WEBDSH_PROXY_GIT_HOSTS || "github.com,gitlab.com,bitbucket.org").split(",").map((s: string) => s.trim()).filter(Boolean);

/** The pod's network boot option: the CORS proxy and a route through it per git host; none with VITE_WEBDSH_PROXY=off. */
export function networkOptions(): { network?: { corsProxy: string; routes: { host: string; via: "cors-proxy" }[] } } {
	if (PROXY === "off") return {};
	return { network: { corsProxy: PROXY, routes: GIT_HOSTS.map((host) => ({ host, via: "cors-proxy" as const })) } };
}
