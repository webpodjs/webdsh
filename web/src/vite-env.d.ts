/// <reference types="vite/client" />

interface ImportMetaEnv {
	/** The pod's CORS proxy (network.ts): its base URL, or "off"; default the site's /_proxy. */
	readonly VITE_WEBDSH_PROXY?: string;
	/** The git hosts routed through it, comma-separated: the Worker's PROXY_GIT_HOSTS. */
	readonly VITE_WEBDSH_PROXY_GIT_HOSTS?: string;
	/** GitHub's device code flow for the Host (host.ts, githubAuthEndpoint); default the site's /_auth/github. */
	readonly VITE_WEBDSH_GITHUB_AUTH?: string;
}

/** The build's execution origin on WebDSH's own site, and where it is used (vite.config.ts, execOrigin.ts). */
declare const __WEBDSH_EXEC_SAME_SITE__: { url: string; where: string };

/** The hosts of WebDSH (vite.config.ts). */
declare const __WEBDSH_SITE_HOSTS__: string[];
/** The domain of their sites' partitions: <key>-<a host's first label>.<it> (vite.config.ts). */
declare const __WEBDSH_PARTITION_DOMAIN__: string;

/** dsh.json: the DeepSeek Harness release the page and its Host tree are of. */
declare const __WEBDSH_DSH__: { version: string; prefix: string; port: number };

declare module "virtual:webpod" {
	import type { Pod } from "@webpodjs/sdk";
	export function bootPod(options?: Record<string, unknown>): Promise<Pod>;
	export const preview: Record<string, unknown>;
	/** The execution origin's exec-frame.html, where the pods run and keep their files; null: in this page. */
	export const executionOrigin: string | null;
}

declare module "@deepseek-ai/dsh-client-web/injections" {
	/** Executes the Host's index injection rows in order; `loadScript` runs a script-src row. */
	export function applyIndexInjections(rows: readonly unknown[], loadScript: (src: string) => Promise<void>): Promise<void>;
}
