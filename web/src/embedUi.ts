// What the user sees of an embedding site, outside the Client: in a tab of a site's partition, the site asks once
// before WebDSH attaches to its pod (the user's choice, remembered for that partition), and a notice says whose pod
// it is; in an iframe on the site's pod, the notice says that the keys entered there are within that site's reach.

const TEXT = {
	en: {
		ask: (site: string) => site + " wants to open WebDSH on its pod.",
		detail: "WebDSH runs its agent in that site's pod, and the site's plugins in this tab. The site can read the files, the sessions and the API keys you enter here, and change what this tab shows; your own WebDSH stays apart.",
		allow: "Open",
		deny: "Cancel",
		denied: "The user did not allow it",
		onPod: (site: string) => "On " + site + "'s pod: its plugins run here, and keys entered here are within its reach.",
		close: "Dismiss",
	},
	zh: {
		ask: (site: string) => site + " 想在它的 Pod 上打开 WebDSH。",
		detail: "WebDSH 将在该站点的 Pod 中运行 agent，并在此标签页中运行该站点的插件。该站点可以读取这里的文件、会话以及你在此输入的 API 密钥，也可以改变此标签页显示的内容；你自己的 WebDSH 不受影响。",
		allow: "打开",
		deny: "取消",
		denied: "用户未允许",
		onPod: (site: string) => "运行在 " + site + " 的 Pod 上：该站点的插件在此运行，在此输入的密钥对该站点可见。",
		close: "关闭",
	},
};
const text = () => (navigator.language.toLowerCase().startsWith("zh") ? TEXT.zh : TEXT.en);

/** A site as the user knows it: its host (its origin, for a scheme other than https). */
export function siteName(origin: string): string {
	try {
		const u = new URL(origin);
		return u.protocol === "https:" ? u.host : u.origin;
	} catch {
		return origin;
	}
}

const ALLOWED = "webdsh-embed-allowed";

/**
 * Asks the user whether `origin` may open WebDSH on its pod, once: a yes is remembered in this partition's storage
 * (it is that origin's alone). Rejects with an EPERM error on a no.
 */
export async function askToAttach(origin: string): Promise<void> {
	try {
		if (localStorage.getItem(ALLOWED) === origin) return;
	} catch {}
	const t = text();
	const dialog = document.createElement("dialog");
	dialog.className = "webdsh-embed-ask";
	const style = document.createElement("style");
	style.textContent = CSS;
	const title = document.createElement("p");
	title.className = "title";
	title.textContent = t.ask(siteName(origin));
	const detail = document.createElement("p");
	detail.textContent = t.detail;
	const buttons = document.createElement("div");
	const deny = document.createElement("button");
	deny.type = "button";
	deny.textContent = t.deny;
	const allow = document.createElement("button");
	allow.type = "button";
	allow.className = "primary";
	allow.textContent = t.allow;
	buttons.append(deny, allow);
	dialog.append(style, title, detail, buttons);
	document.body.append(dialog);
	dialog.showModal();
	const yes = await new Promise<boolean>((resolve) => {
		allow.onclick = () => resolve(true);
		deny.onclick = () => resolve(false);
		dialog.oncancel = (e) => { e.preventDefault(); resolve(false); };
	});
	dialog.close();
	dialog.remove();
	if (!yes) throw Object.assign(new Error(t.denied), { code: "EPERM" });
	try {
		localStorage.setItem(ALLOWED, origin);
	} catch {}
}

/** A notice that WebDSH runs on `origin`'s pod, which the user can dismiss. */
export function showOnPodNotice(origin: string): void {
	const t = text();
	const bar = document.createElement("div");
	bar.className = "webdsh-embed-notice";
	bar.setAttribute("role", "status");
	const style = document.createElement("style");
	style.textContent = CSS;
	const message = document.createElement("span");
	message.textContent = t.onPod(siteName(origin));
	const close = document.createElement("button");
	close.type = "button";
	close.setAttribute("aria-label", t.close);
	close.textContent = "×";
	close.onclick = () => bar.remove();
	bar.append(style, message, close);
	document.body.append(bar);
}

const CSS = `
.webdsh-embed-ask { max-width: 440px; padding: 20px; border: 0; border-radius: 12px; background: Canvas; color: CanvasText; box-shadow: 0 8px 40px rgb(0 0 0 / 30%); font: 14px/1.5 system-ui, sans-serif; }
.webdsh-embed-ask::backdrop { background: rgb(0 0 0 / 40%); }
.webdsh-embed-ask .title { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
.webdsh-embed-ask p { margin: 0 0 16px; }
.webdsh-embed-ask div { display: flex; justify-content: flex-end; gap: 8px; }
.webdsh-embed-ask button, .webdsh-embed-notice button { padding: 4px 14px; border-radius: 8px; border: 1px solid rgb(127 127 127 / 40%); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.webdsh-embed-ask button.primary { border-color: #4d6bfe; background: #4d6bfe; color: #fff; }
.webdsh-embed-notice { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 2147483000; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px); padding: 6px 8px 6px 12px; border-radius: 10px; background: Canvas; color: CanvasText; box-shadow: 0 4px 24px rgb(0 0 0 / 25%); font: 13px/1.4 system-ui, sans-serif; }
.webdsh-embed-notice button { padding: 0 8px; border: 0; font-size: 16px; }
`;
