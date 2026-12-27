/** The pod's listening ports as one live list. */
import type { PreviewListen, PreviewNet } from './pod.ts'

/** One previewable port: several listeners on one port (`127.0.0.1` and `::1`) are one entry. */
export interface PortEntry {
  readonly port: number
  readonly runner: 'host' | 'guest'
  readonly command?: string
}

/**
 * Fold listeners into previewable ports, sorted by port; inspector ports are left out.
 * @param listens - the pod's listeners.
 * @returns one entry per port.
 */
export function portEntries(listens: Iterable<PreviewListen>): PortEntry[] {
  const byPort = new Map<number, PortEntry>()
  for (const l of listens) {
    if (l.inspector === true || byPort.has(l.port)) continue
    byPort.set(l.port, l.command === undefined ? { port: l.port, runner: l.runner } : { port: l.port, runner: l.runner, command: l.command })
  }
  return [...byPort.values()].sort((a, b) => a.port - b.port)
}

const key = (l: PreviewListen): string => `${l.runner}|${l.address}|${l.port}`

/**
 * Follow the pod's listeners.
 * @param net - the pod's networking.
 * @param changed - called with the ports after every change.
 * @returns stops following.
 */
export function watchPorts(net: PreviewNet, changed: (ports: PortEntry[]) => void): () => void {
  const table = new Map<string, PreviewListen>()
  const publish = (): void => { changed(portEntries(table.values())) }
  const stopListen = net.on('listen', (l) => { table.set(key(l), l); publish() })
  const stopClose = net.on('close', (l) => { table.delete(key(l)); publish() })
  return () => { stopListen(); stopClose() }
}
