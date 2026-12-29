// The pod's tools, downloaded in the background: WebPod's default tools of a host-only pod (coreutils, busybox's
// applets, ripgrep, jq) and WebDSH's own (git, curl, TOOLS), registered with their launchers once the pod is up (not
// with the boot's `tools`, whose failure, in a tab that does not run the pod's host processes, would fail the boot), each
// downloaded on its first run. A command DSH runs in its sandbox (landlock-run, read-only but for its workspace) cannot
// download its package: the download writes to ~/.webpod, which the sandbox denies, and the command fails with EACCES.
// So once the Client is connected to the Host, the Host tree is in and the page is idle, the page installs every package
// that is still lazy, one at a time.
// A failure is left for the next try (the network back, the next load): a command run meanwhile downloads its own.
//
// Then git and curl run once (--version), outside the sandbox: wpm checks a package's files the first time one of its
// commands runs after a boot and marks it checked in /tmp. Where the pod has no shared tool store (WebKit without
// OPFS), a WebAssembly program with threads or sockets (git's and curl's wasix-lite) starts only once that mark is
// there, and in the read-only sandbox, which cannot write it, its first run failed (exit 126).
import type { Pod, ToolLock } from "@webpodjs/sdk";

/** WebDSH's tools besides WebPod's defaults, pinned: git (WebAssembly, on the host) and curl. */
export const TOOLS: ToolLock[] = [
	{ name: "@webpodjs/tool-git", version: "2.56.1-wp.3", integrity: "sha512-TF1yDa1VqWYxGTbxBoDkow5Uy6FL8G8xovTkeQIpQ7NFL+rO/x2xcZQHMa35u8vnYa2ZqZHi4Q6RqiF0x7eX/g==", commands: ["git"] },
	{ name: "@webpodjs/tool-curl", version: "8.23.0-wp.1", integrity: "sha512-L542dHzzJHulW8JIvMckTU873Loso2+578pdo3BOx2OfLaudjKnIMJT1o7yNY4BfG7izUmghgR+Hn2K1s4x1Pg==", commands: ["curl"] },
];

/** How long after the Client's connection (and the Host tree) the downloads start. */
const IDLE_MS = 10_000;

const debug = (...args: unknown[]) => console.debug("[webdsh] tools:", ...args);

let registered: Promise<unknown> = Promise.resolve();

/** Registers TOOLS' launchers in the pod (their packages downloaded later). */
export function registerTools(pod: Pod): void {
	registered = pod.tools.register(TOOLS).catch((e: Error) => debug("register:", e.message));
}

/** Installs the pod's lazy tool packages in the background, now (after IDLE_MS) and when the network comes back. */
export function preinstallTools(pod: Pod): void {
	let running: Promise<void> | null = null;
	const run = () => (running ??= installLazy(pod).finally(() => { running = null; }));
	setTimeout(() => {
		void run();
		addEventListener("online", () => void run());
	}, IDLE_MS);
}

async function installLazy(pod: Pod): Promise<void> {
	const start = performance.now();
	await registered;
	let lazy;
	try {
		lazy = (await pod.tools.list()).filter((t) => t.lazy);
	} catch (e) {
		return debug("list:", (e as Error).message);
	}
	for (const t of lazy) {
		const t0 = performance.now();
		try {
			await pod.tools.install([{ name: t.name, version: t.version, integrity: t.lazy!, commands: t.commands }]);
			debug(t.name + "@" + t.version + " after " + Math.round(performance.now() - t0) + " ms");
		} catch (e) {
			debug(t.name + "@" + t.version + ":", (e as Error).message);
		}
	}
	for (const t of TOOLS) {
		const r = await pod.exec(t.commands[0], ["--version"]).catch((e: Error) => ({ code: -1, stderr: e.message }));
		if (r.code !== 0) debug(t.commands[0] + " --version:", r.code, r.stderr.trim());
	}
	debug("done after " + Math.round(performance.now() - start) + " ms");
}
