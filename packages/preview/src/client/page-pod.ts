/** The page's pod, as the WebDSH page shares it with its Client plugins: the one place this package reaches it. */
import type { PreviewListen, PreviewNet } from './pod.ts'

interface PageNet {
  expose(port: number): Promise<string>
  on(event: 'listen' | 'close', listener: (e: PreviewListen) => void): () => void
  listening(): Promise<PreviewListen[]>
}

function pagePod(): Promise<{ readonly net: PageNet }> {
  const shared = (globalThis as { __WEBDSH__?: { pod?: Promise<{ readonly net: PageNet }> } }).__WEBDSH__
  return shared?.pod ?? Promise.reject(new Error('this page has no pod'))
}

/**
 * The pod's networking, usable before the pod is up: calls wait for it.
 * @returns networking of the page's pod.
 */
export function pageNet(): PreviewNet {
  const pod = pagePod()
  // A page without a pod fails each call; the shared promise itself is not a failure to report.
  pod.catch((_noPod: unknown) => {})
  return {
    expose: async port => (await pod).net.expose(port),
    listening: async () => (await pod).net.listening(),
    on: (event, listener) => {
      let stop: (() => void) | undefined
      let stopped = false
      pod.then((p) => { if (!stopped) stop = p.net.on(event, listener) }, (_noPod: unknown) => {
        // Without a pod there are no listeners to follow.
      })
      return () => { stopped = true; stop?.() }
    },
  }
}
