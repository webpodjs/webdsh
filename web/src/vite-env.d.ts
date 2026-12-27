/// <reference types="vite/client" />

/** The build's execution origin on WebDSH's own site, and where it is used (vite.config.ts, execOrigin.ts). */
declare const __WEBDSH_EXEC_SAME_SITE__: { url: string; where: string };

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
