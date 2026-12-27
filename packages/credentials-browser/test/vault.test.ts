import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { maskCredential, Vault } from '../src/vault.ts'

let databases = 0
const open = (database = `vault-test-${databases++}`) => Vault.open({ database })

describe('Vault', () => {
  it('stores, describes and removes a reference', async () => {
    const vault = await open()
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBeUndefined()
    await vault.set('DEEPSEEK_API_KEY', 'sk-0123456789abcdefghij')
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-0123456789abcdefghij')
    expect(await vault.describe('DEEPSEEK_API_KEY')).toEqual({ configured: true, masked: 'sk-01234•••••••••••ghij' })
    await vault.unset('DEEPSEEK_API_KEY')
    expect(await vault.describe('DEEPSEEK_API_KEY')).toEqual({ configured: false })
    vault.close()
  })

  it('keeps values encrypted at rest under a non-extractable key', async () => {
    const database = `vault-test-${databases++}`
    const vault = await open(database)
    await vault.set('SECRET', 'plain-text-value')
    vault.close()
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database)
      request.onsuccess = () => { resolve(request.result) }
      request.onerror = () => { reject(request.error) }
    })
    const read = <T>(store: string, key: string) => new Promise<T>((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).get(key)
      request.onsuccess = () => { resolve(request.result as T) }
      request.onerror = () => { reject(request.error) }
    })
    const sealed = await read<{ data: ArrayBuffer }>('references', 'SECRET')
    expect(new TextDecoder().decode(sealed.data)).not.toContain('plain-text-value')
    const key = await read<CryptoKey>('meta', 'aes-gcm')
    expect(key.extractable).toBe(false)
    db.close()
    const reopened = await open(database)
    expect(await reopened.resolve('SECRET')).toBe('plain-text-value')
    reopened.close()
  })

  it('refuses empty values and malformed names', async () => {
    const vault = await open()
    await expect(vault.set('A', '')).rejects.toThrow(/empty/)
    await expect(vault.set('not a name', 'x')).rejects.toThrow(TypeError)
    await expect(vault.readRecord('nokey')).rejects.toThrow(TypeError)
    vault.close()
  })

  it('writes records conditionally on their version', async () => {
    const vault = await open()
    expect(await vault.readRecord('llm-pi-ai/openai')).toEqual({ record: null, version: 0 })
    expect(await vault.writeRecord('llm-pi-ai/openai', { kind: 'api-key', key: 'k1' }, 0)).toBe(true)
    expect(await vault.writeRecord('llm-pi-ai/openai', { kind: 'api-key', key: 'k2' }, 0)).toBe(false)
    expect(await vault.readRecord('llm-pi-ai/openai')).toEqual({ record: { kind: 'api-key', key: 'k1' }, version: 1 })
    expect(await vault.listRecords()).toEqual([{ key: 'llm-pi-ai/openai', kind: 'api-key' }])
    expect(await vault.writeRecord('llm-pi-ai/openai', null, 1)).toBe(true)
    expect(await vault.readRecord('llm-pi-ai/openai')).toEqual({ record: null, version: 2 })
    expect(await vault.listRecords()).toEqual([])
    vault.close()
  })

  it('reports changes with the writer that made them', async () => {
    const vault = await open()
    const changes: unknown[] = []
    vault.onChange(change => changes.push(change))
    const writer = {}
    await vault.set('A', 'value', { writer })
    await vault.unset('B')
    await vault.writeRecord('a/b', { kind: 'grant', payload: { token: 't' } }, 0)
    expect(changes).toEqual([{ space: 'reference', name: 'A', writer }, { space: 'record', name: 'a/b', writer: undefined }])
    vault.close()
  })
})

describe('maskCredential', () => {
  it('hides short values entirely', () => {
    expect(maskCredential('sk-short')).toBe('••••••••')
  })
})
