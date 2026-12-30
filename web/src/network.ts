// The pod's network: git's remotes on github.com, gitlab.com and bitbucket.org go through the site's CORS proxy (/_proxy,
// deploy/src/proxy/), as WebPod's CORS proxy: their git endpoints send no CORS headers, and git (its remote helper, a
// host process) makes its requests with the browser's fetch(). The page's own origin over HTTPS is routed too: the
// execution origin denies the pod the page's origin unless the page routes it, and the GitHub sign-in's device flow is
// there (/_auth/github, src/host.ts githubAuthEndpoint). Only HTTPS through fetch(), without credentials: not WebSockets,
// which would carry the origin's cookies in Firefox. Everything else goes as WebPod routes it by default.

type Route = { host: string; ports?: number; protocol?: "tls"; via: "cors-proxy" | "fetch" };

/** What the build sets: the proxy's base URL (its protocol's <base>/v1/fetch; "off": none) and the git hosts routed through it (the Worker's PROXY_GIT_HOSTS). */
interface NetworkEnv { VITE_WEBDSH_PROXY?: string; VITE_WEBDSH_PROXY_GIT_HOSTS?: string }

/** The pod's network boot option: the page's own origin over HTTPS, and the CORS proxy with a route through it per git host (none with VITE_WEBDSH_PROXY=off). */
export function networkOptions(page: { protocol: string; hostname: string; port: string; origin: string } = location, env: NetworkEnv = import.meta.env): { network?: { corsProxy?: string; routes: Route[] } } {
	const routes: Route[] = [];
	if (page.protocol === "https:") routes.push({ host: page.hostname, ports: Number(page.port || 443), protocol: "tls", via: "fetch" });
	const proxy = env.VITE_WEBDSH_PROXY ?? page.origin + "/_proxy";
	if (proxy !== "off") {
		const hosts = (env.VITE_WEBDSH_PROXY_GIT_HOSTS || "github.com,gitlab.com,bitbucket.org").split(",").map((s) => s.trim()).filter(Boolean);
		routes.push(...hosts.map((host) => ({ host, via: "cors-proxy" as const })));
	}
	if (!routes.length) return {};
	return { network: { ...(proxy !== "off" ? { corsProxy: proxy } : {}), routes } };
}
