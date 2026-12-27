import { describe, expect, it } from 'vitest'
import { EMPTY_HISTORY, back, current, forward, navigate, parseAddress, reload } from '../src/client/navigation.ts'

describe('parseAddress', () => {
  it('gives loopback hosts http and others https', () => {
    expect(parseAddress('localhost:5173')).toEqual({ ok: true, url: 'http://localhost:5173/' })
    expect(parseAddress('127.0.0.1:8000/a')).toEqual({ ok: true, url: 'http://127.0.0.1:8000/a' })
    expect(parseAddress('example.com')).toEqual({ ok: true, url: 'https://example.com/' })
    expect(parseAddress('https://localhost:8443/')).toEqual({ ok: true, url: 'https://localhost:8443/' })
  })

  it('refuses other schemes, credentials and the application origin', () => {
    expect(parseAddress('  ')).toEqual({ ok: false, reason: 'empty' })
    expect(parseAddress('javascript:alert(1)')).toEqual({ ok: false, reason: 'protocol' })
    expect(parseAddress('file:///etc/passwd')).toEqual({ ok: false, reason: 'protocol' })
    expect(parseAddress('http://a:b@localhost:1/')).toEqual({ ok: false, reason: 'credentials' })
    expect(parseAddress('https://dsh.webpod.top/x', 'https://dsh.webpod.top')).toEqual({ ok: false, reason: 'application-origin' })
  })
})

describe('history', () => {
  it('goes back and forward and drops forward entries on a new address', () => {
    let h = navigate(navigate(EMPTY_HISTORY, 'a'), 'b')
    expect(current(h)).toBe('b')
    h = back(h)
    expect(current(h)).toBe('a')
    expect(current(forward(h))).toBe('b')
    h = navigate(h, 'c')
    expect(h.entries).toEqual(['a', 'c'])
    expect(forward(h)).toBe(h)
  })

  it('reloads the current address with a new revision', () => {
    const h = navigate(EMPTY_HISTORY, 'a')
    expect(navigate(h, 'a').revision).toBe(h.revision + 1)
    expect(reload(h).entries).toEqual(['a'])
    expect(reload(EMPTY_HISTORY)).toBe(EMPTY_HISTORY)
  })
})
