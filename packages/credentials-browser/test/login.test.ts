// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { ApiKeyCheck } from '../src/api-key.ts'
import { LOGIN_TEXT, mountApiKeyLogin } from '../src/login.ts'
import { Vault } from '../src/vault.ts'

const settle = () => new Promise(resolve => setTimeout(resolve, 20))
let databases = 0

async function mount(check: (key: string) => Promise<ApiKeyCheck>) {
  const vault = await Vault.open({ database: `login-test-${databases++}` })
  const container = document.createElement('div')
  document.body.append(container)
  const unmount = mountApiKeyLogin(container, { vault, text: LOGIN_TEXT.en, check })
  await settle()
  const q = <T extends Element>(selector: string) => container.querySelector<T>(selector)
  const submit = async (key: string) => {
    const input = q<HTMLInputElement>('.webdsh-apikey-input')!
    input.value = key
    input.dispatchEvent(new Event('input'))
    q<HTMLFormElement>('.webdsh-apikey-form')!.requestSubmit()
    await settle()
  }
  return { vault, container, q, submit, unmount }
}

describe('mountApiKeyLogin', () => {
  it('stores a checked key and shows it masked', async () => {
    const { vault, q, submit } = await mount(async () => ({ ok: true }))
    await submit('sk-0123456789abcdefghij')
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-0123456789abcdefghij')
    expect(q('.webdsh-apikey-masked')?.textContent).toBe('sk-01234•••••••••••ghij')
    q<HTMLButtonElement>('.webdsh-apikey-sign-out')!.click()
    await settle()
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBeUndefined()
    expect(q('.webdsh-apikey-input')).not.toBeNull()
  })

  it('does not store a rejected key', async () => {
    const { vault, q, submit } = await mount(async () => ({ ok: false, reason: 'rejected', status: 401 }))
    await submit('sk-wrong')
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBeUndefined()
    expect(q('.webdsh-apikey-error')?.textContent).toBe(LOGIN_TEXT.en.rejected)
    expect(q('.webdsh-apikey-save-unchecked')).toBeNull()
  })

  it('offers to store an unchecked key after a network failure', async () => {
    const { vault, q, submit } = await mount(async () => ({ ok: false, reason: 'network', message: 'offline' }))
    await submit('sk-offline')
    expect(q('.webdsh-apikey-error')?.textContent).toBe(LOGIN_TEXT.en.network)
    q<HTMLButtonElement>('.webdsh-apikey-save-unchecked')!.click()
    await settle()
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-offline')
  })

  it('follows a key stored elsewhere', async () => {
    const { vault, q } = await mount(async () => ({ ok: true }))
    await vault.set('DEEPSEEK_API_KEY', 'sk-0123456789abcdefghij')
    await settle()
    expect(q('.webdsh-apikey-signed-in')).not.toBeNull()
  })
})
