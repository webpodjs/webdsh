import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { CredentialOverlay } from '../src/overlay.ts'
import { Vault } from '../src/vault.ts'

let databases = 0
const open = () => Vault.open({ database: `overlay-test-${databases++}` })
const grant = (token: string) => ({ kind: 'grant' as const, payload: { token } })

describe('CredentialOverlay', () => {
  it('asks the provider for a provided reference each time, and refuses to store it', async () => {
    const vault = await open()
    await vault.set('DEEPSEEK_API_KEY', 'sk-stored-in-the-vault-0000')
    const fetchReference = vi.fn(async (ref: string) => ref === 'DEEPSEEK_API_KEY' ? 'sk-from-the-site-0123456789' : null)
    const overlay = new CredentialOverlay(vault, { provider: 'https://app.example', fetchReference })
    overlay.provideReferences(['DEEPSEEK_API_KEY', 'OTHER'])
    expect(await overlay.resolve('DEEPSEEK_API_KEY')).toBe('sk-from-the-site-0123456789')
    expect(await overlay.resolve('DEEPSEEK_API_KEY')).toBe('sk-from-the-site-0123456789')
    expect(fetchReference).toHaveBeenCalledTimes(2)
    expect(await overlay.resolve('OTHER')).toBeUndefined()
    expect((await overlay.describe('DEEPSEEK_API_KEY')).configured).toBe(true)
    await expect(overlay.set('DEEPSEEK_API_KEY', 'sk-x')).rejects.toThrow('provided by https://app.example')
    await expect(overlay.unset('DEEPSEEK_API_KEY')).rejects.toThrow('provided by')
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-stored-in-the-vault-0000')
    vault.close()
  })

  it('leaves the other references and records to the vault', async () => {
    const vault = await open()
    const overlay = new CredentialOverlay(vault, { provider: 'https://app.example' })
    await overlay.set('KEY', 'value-of-the-key')
    expect(await vault.resolve('KEY')).toBe('value-of-the-key')
    expect(await overlay.writeRecord('a/b', grant('t'), 0)).toBe(true)
    expect((await vault.readRecord('a/b')).record).toEqual(grant('t'))
    vault.close()
  })

  it('keeps a provided record and the Host\'s writes to it in memory, never in the vault', async () => {
    const vault = await open()
    await vault.writeRecord('webdsh-github/account', grant('stored'), 0)
    const onRecordWritten = vi.fn()
    const overlay = new CredentialOverlay(vault, { provider: 'https://app.example', onRecordWritten })
    const changes: string[] = []
    overlay.onChange(c => changes.push(c.space + ':' + c.name))
    overlay.provideRecord('webdsh-github/account', grant('provided'))
    const read = await overlay.readRecord('webdsh-github/account')
    expect(read.record).toEqual(grant('provided'))
    expect(await overlay.writeRecord('webdsh-github/account', grant('rewritten'), read.version + 5)).toBe(false)
    expect(await overlay.writeRecord('webdsh-github/account', null, read.version)).toBe(true)
    expect(onRecordWritten).toHaveBeenCalledWith('webdsh-github/account', null)
    expect((await overlay.readRecord('webdsh-github/account')).record).toBeNull()
    expect((await vault.readRecord('webdsh-github/account')).record).toEqual(grant('stored'))
    expect(await overlay.listRecords()).toEqual([])
    overlay.provideRecord('webdsh-github/account', undefined)
    expect((await overlay.readRecord('webdsh-github/account')).record).toEqual(grant('stored'))
    expect(changes).toEqual(['record:webdsh-github/account', 'record:webdsh-github/account', 'record:webdsh-github/account'])
    vault.close()
  })

  it('a record provided as none cannot be written', async () => {
    const vault = await open()
    const overlay = new CredentialOverlay(vault, { provider: 'https://app.example' })
    overlay.provideRecord('webdsh-github/account', null)
    await expect(overlay.writeRecord('webdsh-github/account', grant('t'), 1)).rejects.toThrow('provided by')
    expect((await vault.readRecord('webdsh-github/account')).record).toBeNull()
    vault.close()
  })
})
