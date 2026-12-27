/** What the preview plugins use of the page's pod. */

/** A listening TCP port of the pod, as `pod.net.on('listen')` reports it. */
export interface PreviewListen {
  readonly port: number
  readonly address: string
  readonly runner: 'host' | 'guest'
  readonly pid: number | null
  readonly command?: string
  readonly inspector?: boolean
}

/** The part of `Pod['net']` the preview needs; the page's pod service provides it. */
export interface PreviewNet {
  expose(port: number): Promise<string>
  on(event: 'listen' | 'close', listener: (e: PreviewListen) => void): () => void
  listening(): Promise<PreviewListen[]>
}
