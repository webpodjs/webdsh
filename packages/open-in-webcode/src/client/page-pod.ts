/** The page's pod, as the WebDSH page shares it with its Client plugins: the one place this package reaches it. */
import type { CopyFs } from './collect.ts'

function pagePod(): Promise<{ readonly fs: CopyFs }> {
  const shared = (globalThis as { __WEBDSH__?: { pod?: Promise<{ readonly fs: CopyFs }> } }).__WEBDSH__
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
