import { describe, expect, it } from 'vitest'
import { resolvePreviewArgs } from '../src/host/args.ts'

describe('resolvePreviewArgs', () => {
  it('takes a port and a path', () => {
    expect(resolvePreviewArgs({ port: 5173 })).toEqual({ port: 5173, url: 'http://localhost:5173/' })
    expect(resolvePreviewArgs({ port: 5173, path: '/docs?x=1' })).toEqual({ port: 5173, url: 'http://localhost:5173/docs?x=1' })
  })

  it('takes a loopback URL and shows it as localhost', () => {
    expect(resolvePreviewArgs({ url: 'http://127.0.0.1:8000/a' })).toEqual({ port: 8000, url: 'http://localhost:8000/a' })
  })

  it('refuses ambiguous, missing and foreign targets', () => {
    expect(() => resolvePreviewArgs({})).toThrow('exactly one')
    expect(() => resolvePreviewArgs({ url: 'http://localhost:1/', port: 1 })).toThrow('exactly one')
    expect(() => resolvePreviewArgs({ url: 'https://example.com/' })).toThrow('not a localhost')
    expect(() => resolvePreviewArgs({ url: 'http://localhost:1/', path: '/x' })).toThrow('path goes with port')
    expect(() => resolvePreviewArgs({ port: 70000 })).toThrow('not a TCP port')
    expect(() => resolvePreviewArgs({ port: 80, path: 'x' })).toThrow('must start with /')
  })
})
