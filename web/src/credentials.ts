// The page's credential vault (packages/credentials-browser): the Host's API keys and sign-in records, encrypted in
// this origin's IndexedDB, never in the pod. The Host asks for them over its IPC channel (host.ts); DeepSeek Harness's
// own first-run dialog and Models page store them through it.
import { Vault } from "../../packages/credentials-browser/src/page.ts";

export { serveCredentials } from "../../packages/credentials-browser/src/page.ts";

/** The vault, opened once per page. */
export const vault: Promise<Vault> = Vault.open();
