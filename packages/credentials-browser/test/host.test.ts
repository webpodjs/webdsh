import 'fake-indexeddb/auto'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey, credentialRef } from '@deepseek-ai/dsh-credentials'
import { afterEach, describe, expect, it } from 'vitest'
import { serveCredentials, type HostChannel } from '../src/bridge.ts'
import BrowserCredentialProvider, { type Config } from '../src/host.ts'
import type { Message } from '../src/protocol.ts'
import { Vault } from '../src/vault.ts'

let databases = 0

/** Wire the provider's process channel to a page bridge inside this process. */
async function setup(config: Partial<Config> = {}) {
  const vault = await Vault.open({ database: `host-test-${databases++}` })
  const listeners = new Set<(message: unknown) => void>()
  const emit = process.emit.bind(process) as (event: string, message: unknown) => boolean
  const page: HostChannel = {
    send: (message) => { setTimeout(() => emit('message', structuredClone(message)), 0) },
    on: (_event, listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
  process.send = ((message: Message) => {
    const copy = JSON.parse(JSON.stringify(message)) as unknown
    setTimeout(() => { for (const listener of listeners) listener(copy) }, 0)
    return true
  }) as typeof process.send
  const stop = serveCredentials(vault, page)
  const ctx = new Context()
  ctx.plugin(BrowserCredentialProvider, { requestTimeoutMs: 10_000, maxWriteAttempts: 8, ...config })
  await new Promise(resolve => setTimeout(resolve, 0))
  const credentials = ctx.get('credentials')
  if (credentials === undefined) throw new Error('provider not mounted')
  return { ctx, vault, credentials, stop }
}

afterEach(() => {
  delete process.send
})

describe('BrowserCredentialProvider', () => {
  it('fails at load without an IPC channel', () => {
    delete process.send
    expect(() => new BrowserCredentialProvider(new Context(), { requestTimeoutMs: 10, maxWriteAttempts: 1 }))
      .toThrow(/no IPC channel/)
  })

  it('resolves, sets and unsets references in the page vault', async () => {
    const { credentials, vault, stop, ctx } = await setup()
    const ref = credentialRef('DEEPSEEK_API_KEY')
    expect(await credentials.resolve(ref)).toBeUndefined()
    expect(await credentials.describe(ref)).toEqual({ configured: false, writable: true })
    const updated: string[] = []
    ctx.on('credentials/reference-updated', name => { updated.push(name) })
    await credentials.set(ref, 'sk-0123456789abcdefghij')
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-0123456789abcdefghij')
    expect(await credentials.resolve(ref)).toEqual({ value: 'sk-0123456789abcdefghij', source: 'browser' })
    expect(await credentials.describe(ref)).toEqual({ configured: true, source: 'browser', writable: true, masked: 'sk-01234•••••••••••ghij' })
    await credentials.unset(ref)
    expect(await credentials.resolve(ref)).toBeUndefined()
    expect(updated).toEqual(['DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'])
    await expect(credentials.set(ref, '')).rejects.toThrow(/empty/)
    stop()
    ctx.registry.delete(BrowserCredentialProvider)
  })

  it('announces changes made in the page', async () => {
    const { credentials, vault, stop, ctx } = await setup()
    const updated: string[] = []
    ctx.on('credentials/reference-updated', name => { updated.push(name) })
    await vault.set('DEEPSEEK_API_KEY', 'sk-from-the-sign-in-panel')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(updated).toEqual(['DEEPSEEK_API_KEY'])
    expect((await credentials.resolve(credentialRef('DEEPSEEK_API_KEY')))?.value).toBe('sk-from-the-sign-in-panel')
    stop()
  })

  it('modifies records with read-modify-write and deletes them', async () => {
    const { credentials, stop } = await setup()
    const key = credentialKey('deepseek-account', 'default')
    expect(await credentials.describeRecord(key)).toEqual({ configured: false, writable: true })
    const written = await credentials.modifyRecord(key, async current => {
      expect(current).toBeUndefined()
      return { kind: 'grant', payload: { token: 't1' } }
    })
    expect(written).toEqual({ kind: 'grant', payload: { token: 't1' } })
    const unchanged = await credentials.modifyRecord(key, async () => undefined)
    expect(unchanged).toEqual({ kind: 'grant', payload: { token: 't1' } })
    expect(await credentials.listRecords()).toEqual([{ key: 'deepseek-account/default', kind: 'grant' }])
    expect(await credentials.describeRecord(key)).toEqual({ configured: true, kind: 'grant', writable: true })
    await credentials.deleteRecord(key)
    expect(await credentials.readRecord(key)).toBeUndefined()
    await credentials.deleteRecord(key)
    stop()
  })

  it('retries a modify when another writer changed the record meanwhile', async () => {
    const { credentials, vault, stop } = await setup()
    const key = credentialKey('llm-pi-ai', 'openai')
    let calls = 0
    const result = await credentials.modifyRecord(key, async (current) => {
      calls++
      if (calls === 1) await vault.writeRecord('llm-pi-ai/openai', { kind: 'api-key', key: 'other' }, 0)
      return { kind: 'api-key', key: `${current?.kind === 'api-key' ? current.key : 'none'}+mine` }
    })
    expect(calls).toBe(2)
    expect(result).toEqual({ kind: 'api-key', key: 'other+mine' })
    stop()
  })

  it('fails a request the page does not answer', async () => {
    const { credentials, stop } = await setup({ requestTimeoutMs: 20 })
    stop()
    await expect(credentials.resolve(credentialRef('X'))).rejects.toThrow(/did not answer resolve within 20 ms/)
  })

  it('reports vault failures', async () => {
    const { credentials, stop } = await setup()
    // A name the Host accepts but the vault refuses never occurs; an unknown operation stands in for a vault failure.
    const failing = credentials as unknown as { request(op: string): Promise<unknown> }
    await expect(failing.request('nope')).rejects.toThrow(/page vault failed: unknown operation "nope"/)
    stop()
  })
})
