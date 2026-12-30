// The page's credential vault (packages/credentials-browser): the Host's API keys and sign-in records, encrypted in
// this origin's IndexedDB, never in the pod. The Host asks for them over its IPC channel (host.ts); DeepSeek Harness's
// own first-run dialog and Models page store them through it. Embedded in another site's page (embed.ts), the vault is
// that site's partition's (its database named after the partition key), and what the site provides (its credentials,
// a GitHub session) is an overlay over it, in memory only.
import { PARTITION_KEY, partitionKey } from "../../sdk/src/protocol.ts";
import { CredentialOverlay, DEFAULT_DATABASE, Vault, type CredentialStore, type OverlayOptions } from "../../packages/credentials-browser/src/page.ts";
import { mode } from "./embed";

export { serveCredentials } from "../../packages/credentials-browser/src/page.ts";

/** The partition key of the site that embeds the page (its own pods and vault are named after it); undefined on WebDSH's own page. */
export const partition: Promise<string | undefined> = mode.kind === "page" ? Promise.resolve(undefined) : mode.kind === "site" ? Promise.resolve(mode.key) : partitionKey(mode.embedder);

/** The vault's database: WebDSH's own, or the embedding site's partition's. */
export const vaultDatabase = (key: string | undefined) => (key && PARTITION_KEY.test(key) ? DEFAULT_DATABASE + "-" + key : DEFAULT_DATABASE);

/** The vault, opened once per page. */
export const vault: Promise<Vault> = partition.then((key) => Vault.open({ database: vaultDatabase(key) }));

const overlayOptions = Promise.withResolvers<OverlayOptions>();

/** Embedded: the overlay's provider (the embedding site) and how to ask it for a reference. */
export function useOverlay(options: OverlayOptions): void {
	overlayOptions.resolve(options);
}

/** The overlay of what the embedding site provides; undefined on WebDSH's own page. */
export const overlay: Promise<CredentialOverlay | undefined> = mode.kind === "page" ? Promise.resolve(undefined) : Promise.all([vault, overlayOptions.promise]).then(([v, o]) => new CredentialOverlay(v, o));

/** What the Host's credentials come from: the vault, or (embedded) the overlay over it. */
export const credentials: Promise<CredentialStore> = mode.kind === "page" ? vault : (overlay as Promise<CredentialOverlay>);
