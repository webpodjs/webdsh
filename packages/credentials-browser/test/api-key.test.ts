import { describe, expect, it } from 'vitest'
import { checkApiKey, normalizeApiKey } from '../src/api-key.ts'

const answer = (status: number) => async () => new Response('{}', { status })

describe('normalizeApiKey', () => {
  it('trims and refuses unusable keys', () => {
    expect(normalizeApiKey('  sk-abc \n')).toEqual({ ok: true, value: 'sk-abc' })
    expect(normalizeApiKey('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeApiKey('sk-a b')).toEqual({ ok: false, reason: 'illegal-characters' })
    expect(normalizeApiKey('sk-密钥')).toEqual({ ok: false, reason: 'illegal-characters' })
  })
})

describe('checkApiKey', () => {
  it('asks the model list with the key', async () => {
    let seen: Request | undefined
    const result = await checkApiKey(' sk-abc ', {
      fetch: async (input, init) => { seen = new Request(input, init); return new Response('{}') },
    })
    expect(result).toEqual({ ok: true })
    expect(seen?.url).toBe('https://api.deepseek.com/models')
    expect(seen?.headers.get('authorization')).toBe('Bearer sk-abc')
  })

  it('tells a rejected key from a network failure and a server failure', async () => {
    expect(await checkApiKey('sk-abc', { fetch: answer(401) })).toEqual({ ok: false, reason: 'rejected', status: 401 })
    expect(await checkApiKey('sk-abc', { fetch: answer(503) })).toEqual({ ok: false, reason: 'server', status: 503 })
    expect(await checkApiKey('sk-abc', { fetch: async () => { throw new TypeError('Failed to fetch') } }))
      .toEqual({ ok: false, reason: 'network', message: 'Failed to fetch' })
    expect(await checkApiKey('', { fetch: answer(200) })).toEqual({ ok: false, reason: 'empty' })
  })
})
