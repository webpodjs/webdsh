// A tab open on a build the site no longer serves: a deploy replaced the site's files (deploy/README.md, "The Host tree
// and caching"), and a file of the former build the page had not got yet is gone (404). The page asks to be reloaded,
// which gets the deployed build (the page itself is never stored).

/** A file of the page's build that the site no longer has. */
export class StaleBuildError extends Error {
	override name = "StaleBuildError";
}

export function isStaleBuild(e: unknown): boolean {
	for (let x = e, i = 0; x && i < 8; x = (x as { cause?: unknown }).cause, i++) if (x instanceof StaleBuildError) return true;
	return false;
}

const TEXT = {
	en: { message: "WebDSH has been updated. Reload the page to use the new version.", reload: "Reload" },
	zh: { message: "WebDSH 已更新，请刷新页面以使用新版本。", reload: "刷新" },
};

let shown = false;

/** A notice over the page with a button that reloads it; once per page. */
export function showReloadPrompt(): void {
	if (shown) return;
	shown = true;
	const text = navigator.language.toLowerCase().startsWith("zh") ? TEXT.zh : TEXT.en;
	const bar = document.createElement("div");
	bar.className = "webdsh-stale";
	bar.setAttribute("role", "alert");
	const style = document.createElement("style");
	style.textContent = CSS;
	const message = document.createElement("span");
	message.textContent = text.message;
	const reload = document.createElement("button");
	reload.type = "button";
	reload.textContent = text.reload;
	reload.onclick = () => location.reload();
	bar.append(style, message, reload);
	document.body.append(bar);
}

const CSS = `
.webdsh-stale { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); z-index: 2147483001; display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px); padding: 10px 14px; border-radius: 10px; background: Canvas; color: CanvasText; box-shadow: 0 4px 24px rgb(0 0 0 / 25%); font: 14px/1.5 system-ui, sans-serif; }
.webdsh-stale button { padding: 4px 12px; border-radius: 8px; border: 1px solid #4d6bfe; background: #4d6bfe; color: #fff; font: inherit; cursor: pointer; }
`;
