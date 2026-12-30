// The GitHub account the Host signed in to (packages/github: the record webdsh-github/account in the page's vault), as
// a GitHub session for WebCode's tab on the pod (packages/open-in-webcode, the WebCode SDK's openOnPod `github`): read
// from the vault each time it is asked for, and kept nowhere else.
import { credentials } from "./credentials";

/** The record the GitHub plugin keeps its account in (packages/github/src/host/index.ts). */
export const ACCOUNT_RECORD = "webdsh-github/account";

/** A GitHub sign-in, as WebCode's SDK takes it. */
export interface GitHubSession {
	readonly accessToken: string;
	readonly scopes: readonly string[];
	readonly account: { readonly id: string; readonly label: string };
}

/** The signed-in account's session, or undefined when no account is signed in. */
export async function githubSession(): Promise<GitHubSession | undefined> {
	const { record } = await (await credentials).readRecord(ACCOUNT_RECORD);
	if (record?.kind !== "grant") return undefined;
	const { token, scopes, user } = (record.payload ?? {}) as { token?: unknown; scopes?: unknown; user?: { id?: unknown; login?: unknown } };
	if (typeof token !== "string" || !token || typeof user?.login !== "string" || user.id === undefined) return undefined;
	return {
		accessToken: token,
		scopes: Array.isArray(scopes) ? scopes.filter((s): s is string => typeof s === "string") : [],
		account: { id: String(user.id), label: user.login },
	};
}

/**
 * A GitHub session an embedding page gave (sdk/'s GitHubSession, checked), as the GitHub plugin keeps an
 * account: its record's payload.
 */
export function accountRecord(session: { accessToken: string; scopes: readonly string[]; account: { id: string; label: string } }): { kind: "grant"; payload: { token: string; scopes: string[]; user: { id: number; login: string } } } {
	return { kind: "grant", payload: { token: session.accessToken, scopes: [...session.scopes], user: { id: Number(session.account.id), login: session.account.label } } };
}
