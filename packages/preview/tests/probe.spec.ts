import { describe, expect, it } from 'vitest'
import { PreviewPortTimeoutError, PreviewProbeError, probeStatus, waitForPort, type ProbeIo } from '../src/host/probe.ts'

function fakeIo(listensAfter: number, response?: Response | Error): ProbeIo & { attempts: number } {
  let clock = 0
  const io = {
    attempts: 0,
    tryConnect: async () => { io.attempts++; return clock >= listensAfter },
    fetch: (async () => { if (response instanceof Error) throw response; return response as Response }) as typeof fetch,
    sleep: async (ms: number) => { clock += ms },
    now: () => clock,
  }
  return io
}

describe('waitForPort', () => {
  it('returns once the port accepts connections', async () => {
    const io = fakeIo(1000)
    await waitForPort(3000, new AbortController().signal, io, 5000)
    expect(io.attempts).toBe(5)
  })

  it('fails with a coded error when nothing listens in time', async () => {
    const io = fakeIo(Infinity)
    await expect(waitForPort(3000, new AbortController().signal, io, 1000)).rejects.toBeInstanceOf(PreviewPortTimeoutError)
  })

  it('stops when the call is cancelled', async () => {
    const controller = new AbortController()
    controller.abort(new DOMException('stop', 'AbortError'))
    await expect(waitForPort(3000, controller.signal, fakeIo(0))).rejects.toThrow('stop')
  })
})

describe('probeStatus', () => {
  it('reports the status without following redirects', async () => {
    const io = fakeIo(0, new Response(null, { status: 302, headers: { location: '/login' } }))
    expect(await probeStatus('http://localhost:3000/', new AbortController().signal, io)).toBe(302)
  })

  it('reports a failed request as a probe error', async () => {
    const io = fakeIo(0, new TypeError('socket hang up'))
    await expect(probeStatus('http://localhost:3000/', new AbortController().signal, io)).rejects.toBeInstanceOf(PreviewProbeError)
  })
})
