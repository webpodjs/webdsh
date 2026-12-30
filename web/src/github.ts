// The GitHub account the Host signed in to (packages/github: the record webdsh-github/account in the page's vault), as
// a GitHub session for WebCode's tab on the pod (packages/open-in-webcode, the WebCode SDK's openOnPod `github`): read
// from the vault each time it is asked for, and kept nowhere else.
import { vault } from "./credentials";

/** The record the GitHub plugin keeps its account in (packages/github/src/host/index.ts). */
const ACCOUNT_RECORD = "webdsh-github/account";

/** A GitHub sign-in, as WebCode's SDK takes it. */
export interface GitHubSession {
	readonly accessToken: string;
	readonly scopes: readonly string[];
	readonly account: { readonly id: string; readonly label: string };
}

/** The signed-in account's session, or undefined when no account is signed in. */
export async function githubSession(): Promise<GitHubSession | undefined> {
	const { record } = await (await vault).readRecord(ACCOUNT_RECORD);
	if (record?.kind !== "grant") return undefined;
	const { token, scopes, user } = (record.payload ?? {}) as { token?: unknown; scopes?: unknown; user?: { id?: unknown; login?: unknown } };
	if (typeof token !== "string" || !token || typeof user?.login !== "string" || user.id === undefined) return undefined;
	return {
		accessToken: token,
		scopes: Array.isArray(scopes) ? scopes.filter((s): s is string => typeof s === "string") : [],
		account: { id: String(user.id), label: user.login },
	};
}
