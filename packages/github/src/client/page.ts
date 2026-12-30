/** The page's pod and GitHub sign-in, as the WebDSH page shares them with its Client plugins (`globalThis.__WEBDSH__`). */
import type { ClonePod } from './repos.ts'

/** The GitHub sign-in as the page reads it from its vault (web/src/github.ts). */
export interface PageGitHubSession {
  readonly accessToken: string
  readonly account: { readonly id: string; readonly label: string }
}

interface PageShare {
  readonly pod?: Promise<ClonePod>
  readonly githubSession?: () => Promise<PageGitHubSession | undefined>
}

function shared(): PageShare | undefined {
  return (globalThis as { __WEBDSH__?: PageShare }).__WEBDSH__
}

/**
 * @returns the page's pod.
 * @throws when the page has none.
 */
export async function pagePod(): Promise<ClonePod> {
  const pod = shared()?.pod
  if (pod === undefined) throw new Error('this page has no pod')
  return await pod
}

/** @returns the signed-in account's session, read from the page's vault, or undefined. */
export async function pageSession(): Promise<PageGitHubSession | undefined> {
  return await shared()?.githubSession?.()
}
