// A tab open on a build the site no longer serves: a deploy replaced the site's files (deploy/README.md, "The Host tree
// and caching"), and a file of the former build the page had not got yet is gone (404). The page asks to be reloaded,
// which gets the deployed build (the page itself is never stored). It does so too when its start failed, or takes
// longer than a start does (main.ts), rather than leave the Client at "Loading plugins…", and when the Host stopped
// (host.ts), rather than leave it at "Reconnecting".

/** A file of the page's build that the site no longer has. */
export class StaleBuildError extends Error {
	override name = "StaleBuildError";
}

export function isStaleBuild(e: unknown): boolean {
	for (let x = e, i = 0; x && i < 8; x = (x as { cause?: unknown }).cause, i++) if (x instanceof StaleBuildError) return true;
	return false;
}

const TEXT = {
	en: {
		updated: "WebDSH has been updated. Reload the page to use the new version.",
		failed: "WebDSH could not start. Reload the page to try again.",
		slow: "WebDSH is taking longer than usual to start. If it stays like this, reload the page.",
		stopped: "WebDSH's Host stopped. Reload the page to start it again.",
		elsewhere: "WebDSH is already open in another tab. Use that tab, or close it: this one then reloads.",
		reload: "Reload",
	},
	zh: {
		updated: "WebDSH 已更新，请刷新页面以使用新版本。",
		failed: "WebDSH 未能启动，请刷新页面重试。",
		slow: "WebDSH 启动比平时慢。如果一直没有进展，请刷新页面。",
		stopped: "WebDSH 的 Host 已停止，请刷新页面重新启动。",
		elsewhere: "WebDSH 已在另一个标签页中打开。请使用那个标签页，或关闭它，此页面随后会自动刷新。",
		reload: "刷新",
	},
};

/**
 * Why the page asks to be reloaded: a new build, a start that failed or takes long, a Host that stopped, or the pod
 * open in another tab.
 */
export type ReloadReason = "updated" | "failed" | "slow" | "stopped" | "elsewhere";

let bar: HTMLElement | undefined;
let shownReason: ReloadReason | undefined;

const RANK: Record<ReloadReason, number> = { slow: 0, failed: 1, stopped: 1, elsewhere: 1, updated: 2 };

/**
 * A notice over the page with a button that reloads it: one per page, which a weightier reason replaces (a slow start
 * that then fails says so, a new build says that), and `hideReloadPrompt` takes away while it is a slow start's.
 */
export function showReloadPrompt(reason: ReloadReason = "updated"): void {
	if (shownReason !== undefined && RANK[shownReason] >= RANK[reason]) return;
	shownReason = reason;
	const text = navigator.language.toLowerCase().startsWith("zh") ? TEXT.zh : TEXT.en;
	bar?.remove();
	bar = document.createElement("div");
	bar.className = "webdsh-stale";
	bar.setAttribute("role", "alert");
	const style = document.createElement("style");
	style.textContent = CSS;
	const message = document.createElement("span");
	message.textContent = text[reason];
	const reload = document.createElement("button");
	reload.type = "button";
	reload.textContent = text.reload;
	reload.onclick = () => location.reload();
	bar.append(style, message, reload);
	document.body.append(bar);
}

/** Takes the notice of a slow start away, once the page started after all. */
export function hideReloadPrompt(): void {
	if (shownReason !== "slow") return;
	bar?.remove();
	bar = shownReason = undefined;
}

const CSS = `
.webdsh-stale { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); z-index: 2147483001; display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px); padding: 10px 14px; border-radius: 10px; background: Canvas; color: CanvasText; box-shadow: 0 4px 24px rgb(0 0 0 / 25%); font: 14px/1.5 system-ui, sans-serif; }
.webdsh-stale button { padding: 4px 12px; border-radius: 8px; border: 1px solid #4d6bfe; background: #4d6bfe; color: #fff; font: inherit; cursor: pointer; }
`;
