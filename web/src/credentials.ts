// The page's credential vault (packages/credentials-browser): the Host's API keys and sign-in records, encrypted in
// this origin's IndexedDB, never in the pod. The Host asks for them over its IPC channel (host.ts); the sign-in panel
// stores the DeepSeek API key before any Host runs.
import { DEEPSEEK_API_KEY, mountApiKeyLogin, Vault } from "../../packages/credentials-browser/src/page.ts";

export { serveCredentials, type HostChannel } from "../../packages/credentials-browser/src/page.ts";

/** The vault, opened once per page. */
export const vault: Promise<Vault> = Vault.open();

const SKIP_TEXT = { en: "Later", zh: "稍后" };

/**
 * Asks for the DeepSeek API key over the page while none is stored: a panel the user can close ("Later": the
 * Client's Models page sets it too). Resolves once a key is stored or the panel is closed.
 */
export async function askForApiKey(v: Vault): Promise<void> {
	if ((await v.describe(DEEPSEEK_API_KEY)).configured) return;
	const zh = navigator.language.toLowerCase().startsWith("zh");
	const overlay = document.createElement("div");
	overlay.className = "webdsh-signin";
	overlay.setAttribute("role", "dialog");
	overlay.setAttribute("aria-modal", "true");
	const style = document.createElement("style");
	style.textContent = SIGNIN_CSS;
	const panel = document.createElement("div");
	panel.className = "webdsh-signin-panel";
	const later = document.createElement("button");
	later.type = "button";
	later.className = "webdsh-signin-later";
	later.textContent = zh ? SKIP_TEXT.zh : SKIP_TEXT.en;
	const body = document.createElement("div");
	panel.append(body, later);
	overlay.append(style, panel);
	document.body.append(overlay);
	await new Promise<void>((resolve) => {
		const unmount = mountApiKeyLogin(body, { vault: v, onChange: (signedIn) => { if (signedIn) done(); } });
		function done(): void {
			unmount();
			overlay.remove();
			resolve();
		}
		later.onclick = done;
	});
}

const SIGNIN_CSS = `
.webdsh-signin { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; background: rgb(0 0 0 / 40%); font: 14px/1.5 system-ui, sans-serif; }
.webdsh-signin-panel { width: min(420px, calc(100vw - 32px)); padding: 24px; border-radius: 12px; background: Canvas; color: CanvasText; box-shadow: 0 8px 32px rgb(0 0 0 / 25%); display: flex; flex-direction: column; gap: 12px; }
.webdsh-apikey-title { margin: 0; font-size: 18px; }
.webdsh-apikey-description { margin: 0; opacity: 0.75; }
.webdsh-apikey-form { display: flex; flex-direction: column; gap: 8px; }
.webdsh-apikey-input { padding: 8px 10px; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); border-radius: 8px; font: inherit; background: Field; color: FieldText; }
.webdsh-apikey-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.webdsh-apikey-actions button, .webdsh-signin-later { padding: 6px 14px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: ButtonFace; color: ButtonText; font: inherit; cursor: pointer; }
.webdsh-apikey-save { background: #4d6bfe !important; color: #fff !important; border-color: #4d6bfe !important; }
.webdsh-apikey-error { margin: 0; color: #d93025; }
.webdsh-signin-later { align-self: flex-end; border: none; background: none; opacity: 0.7; }
`;
