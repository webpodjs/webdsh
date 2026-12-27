import { describe, expect, it } from 'vitest'
import { portEntries, watchPorts } from '../src/client/ports.ts'
import type { PreviewListen, PreviewNet } from '../src/client/pod.ts'

const listen = (port: number, address = '127.0.0.1', extra: Partial<PreviewListen> = {}): PreviewListen =>
  ({ port, address, runner: 'host', pid: 1, ...extra })

describe('portEntries', () => {
  it('folds addresses of one port, sorts and leaves inspectors out', () => {
    expect(portEntries([listen(5173, '::1'), listen(3000), listen(5173), listen(9229, '127.0.0.1', { inspector: true })]))
      .toEqual([{ port: 3000, runner: 'host' }, { port: 5173, runner: 'host' }])
  })
})

describe('watchPorts', () => {
  it('follows listen and close', () => {
    const handlers: Record<string, (e: PreviewListen) => void> = {}
    const net: PreviewNet = {
      expose: async () => '',
      listening: async () => [],
      on: (event, f) => { handlers[event] = f; return () => { delete handlers[event] } },
    }
    const seen: number[][] = []
    const stop = watchPorts(net, ports => seen.push(ports.map(p => p.port)))
    handlers.listen!(listen(3000))
    handlers.listen!(listen(3000, '::1'))
    handlers.close!(listen(3000))
    handlers.close!(listen(3000, '::1'))
    expect(seen).toEqual([[3000], [3000], [3000], []])
    stop()
    expect(Object.keys(handlers)).toEqual([])
  })
})
