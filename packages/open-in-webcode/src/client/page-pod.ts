/** The page's pod, as the WebDSH page shares it with its Client plugins: the one place this package reaches it. */
import type { GitHubSession, SharedPod } from '@webpodjs/webcode-sdk'
import type { CopyFs } from './collect.ts'

/** What this package uses of the page's pod: its files, and its `share` (WebPod 0.8.0 and later) for WebCode. */
interface PagePod {
  readonly fs: CopyFs
  readonly share?: SharedPod['share']
}

function pagePod(): Promise<PagePod> {
  const shared = (globalThis as { __WEBDSH__?: { pod?: Promise<PagePod> } }).__WEBDSH__
  return shared?.pod ?? Promise.reject(new Error('this page has no pod'))
}

/**
 * The pod's files, usable before the pod is up: calls wait for it.
 * @returns the files of the page's pod.
 */
export function pageFs(): CopyFs {
  const pod = pagePod()
  // A page without a pod fails each call; the shared promise itself is not a failure to report.
  pod.catch((_noPod: unknown) => {})
  return {
    readdir: async path => (await pod).fs.readdir(path),
    lstat: async path => (await pod).fs.lstat(path),
    readFile: async path => (await pod).fs.readFile(path),
  }
}

/**
 * The page's pod, for WebCode to attach to.
 * @returns the pod, or undefined where the page has none or its WebPod cannot share one.
 */
export async function shareablePod(): Promise<SharedPod | undefined> {
  const pod = await pagePod().catch((_noPod: unknown) => undefined)
  const share = pod?.share
  return typeof share === 'function' ? { share: options => share.call(pod, options) } : undefined
}

/**
 * The page's GitHub sign-in (the GitHub plugin's account), for WebCode's tab on the pod: asked for each time that tab
 * loads, from the page's vault (`globalThis.__WEBDSH__.githubSession`).
 * @returns the account's session, or undefined where none is signed in (or the page has no such account).
 */
export async function pageGitHubSession(): Promise<GitHubSession | undefined> {
  const shared = (globalThis as { __WEBDSH__?: { githubSession?: () => Promise<GitHubSession | undefined> } }).__WEBDSH__
  return shared?.githubSession?.()
}
