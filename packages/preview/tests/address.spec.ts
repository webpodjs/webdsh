import { describe, expect, it } from 'vitest'
import { isLoopbackHost, loopbackUrl, parseLoopbackUrl, previewUrl } from '../src/address.ts'

describe('parseLoopbackUrl', () => {
  it('reads the port and the rest of loopback URLs', () => {
    expect(parseLoopbackUrl('http://localhost:5173/a/b?c=1#d')).toEqual({ port: 5173, rest: '/a/b?c=1#d' })
    expect(parseLoopbackUrl('http://127.0.0.1:3000')).toEqual({ port: 3000, rest: '/' })
    expect(parseLoopbackUrl('http://[::1]:8080/x')).toEqual({ port: 8080, rest: '/x' })
    expect(parseLoopbackUrl('http://0.0.0.0:4000/')).toEqual({ port: 4000, rest: '/' })
    expect(parseLoopbackUrl('http://app.localhost:4000/')).toEqual({ port: 4000, rest: '/' })
  })

  it('takes the scheme default port', () => {
    expect(parseLoopbackUrl('http://localhost/')?.port).toBe(80)
    expect(parseLoopbackUrl('https://localhost/')?.port).toBe(443)
  })

  it('leaves other URLs alone', () => {
    expect(parseLoopbackUrl('https://example.com:5173/')).toBeUndefined()
    expect(parseLoopbackUrl('http://localhost.example.com:5173/')).toBeUndefined()
    expect(parseLoopbackUrl('http://user:pw@localhost:5173/')).toBeUndefined()
    expect(parseLoopbackUrl('ftp://localhost:21/')).toBeUndefined()
    expect(parseLoopbackUrl('not a url')).toBeUndefined()
  })
})

describe('isLoopbackHost', () => {
  it('accepts 127.0.0.0/8 only', () => {
    expect(isLoopbackHost('127.1.2.3')).toBe(true)
    expect(isLoopbackHost('128.0.0.1')).toBe(false)
  })
})

describe('previewUrl', () => {
  it('appends to a preview at the root of its own origin', () => {
    expect(previewUrl('https://abc.webpodsandbox.top/', '/a?b#c')).toBe('https://abc.webpodsandbox.top/a?b#c')
  })

  it('appends under a shared preview prefix', () => {
    expect(previewUrl('https://p.example/__webpod/pod1/5173/', '/src/main.ts?t=1'))
      .toBe('https://p.example/__webpod/pod1/5173/src/main.ts?t=1')
    expect(previewUrl('https://p.example/__webpod/pod1/5173', '/')).toBe('https://p.example/__webpod/pod1/5173/')
  })

  it('cannot leave the prefix through dot segments', () => {
    expect(previewUrl('https://p.example/__webpod/pod1/5173/', '/../../x')).toBe('https://p.example/__webpod/pod1/5173/x')
  })
})

describe('loopbackUrl', () => {
  it('builds the address the preview shows', () => {
    expect(loopbackUrl(3000, '/')).toBe('http://localhost:3000/')
    expect(loopbackUrl(3000, '/api?x=1')).toBe('http://localhost:3000/api?x=1')
  })
})
