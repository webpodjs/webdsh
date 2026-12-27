/** Wait for a pod port and read the status of one page of it. */
import { connect } from 'node:net'
import { HarnessError } from '@deepseek-ai/dsh-llm'

/** How long `open_preview` waits for a port to accept connections. */
export const PREVIEW_WAIT_MS = 30_000
/** Pause between two connection attempts while waiting. */
export const PREVIEW_RETRY_MS = 250
/** How long the status probe may take once the port accepts connections. */
export const PREVIEW_PROBE_MS = 10_000

/** No process of the pod listened on the port before the wait ended. */
export class PreviewPortTimeoutError extends HarnessError {
  constructor(readonly port: number, waitedMs: number) {
    super(`nothing listens on port ${port} of the pod after ${waitedMs} ms; start the server first, or check its port`, 'PREVIEW_PORT_TIMEOUT')
  }
}

/** The port accepted connections but the page did not answer with an HTTP response. */
export class PreviewProbeError extends HarnessError {
  constructor(readonly url: string, options?: ErrorOptions) {
    super(`${url} accepted a connection but returned no HTTP response`, 'PREVIEW_PROBE_FAILED', options)
  }
}

/** I/O the probe uses; tests replace it. */
export interface ProbeIo {
  /** @returns whether a TCP connection to the port succeeded. */
  readonly tryConnect: (port: number, signal: AbortSignal) => Promise<boolean>
  readonly fetch: typeof fetch
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>
  readonly now: () => number
}

/** Node I/O: the pod's loopback is this process's loopback. */
export const nodeProbeIo: ProbeIo = {
  tryConnect: (port, signal) => new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port, signal })
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', () => { socket.destroy(); resolve(false) })
  }),
  fetch: (...args) => fetch(...args),
  sleep: (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  }),
  now: () => Date.now(),
}

/**
 * Wait until the port accepts connections.
 * @param port - TCP port in the pod.
 * @param signal - tool-call cancellation.
 * @param io - connection and clock.
 * @param waitMs - longest wait.
 * @throws PreviewPortTimeoutError when nothing listened in time.
 */
export async function waitForPort(port: number, signal: AbortSignal, io: ProbeIo = nodeProbeIo, waitMs = PREVIEW_WAIT_MS): Promise<void> {
  const deadline = io.now() + waitMs
  for (;;) {
    signal.throwIfAborted()
    if (await io.tryConnect(port, signal)) return
    if (io.now() >= deadline) throw new PreviewPortTimeoutError(port, waitMs)
    await io.sleep(PREVIEW_RETRY_MS, signal)
  }
}

/**
 * Read the HTTP status of one URL of the pod without following redirects.
 * @param url - loopback URL.
 * @param signal - tool-call cancellation.
 * @param io - fetch implementation.
 * @returns the response status; a redirect is reported as its own status.
 * @throws PreviewProbeError when no HTTP response came.
 */
export async function probeStatus(url: string, signal: AbortSignal, io: ProbeIo = nodeProbeIo): Promise<number> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(PREVIEW_PROBE_MS)])
  let response: Response
  try {
    response = await io.fetch(url, { method: 'GET', redirect: 'manual', signal: deadline })
  } catch (error) {
    signal.throwIfAborted()
    throw new PreviewProbeError(url, { cause: error })
  }
  await response.body?.cancel().catch((_cancelled: unknown) => {
    // The body is not read; a failed cancel leaves nothing to release.
  })
  return response.status
}
