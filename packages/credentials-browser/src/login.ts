/**
 * API key sign-in panel for the page: enter, check and store the DeepSeek API
 * key in the vault, show the stored key masked, replace or remove it. It needs
 * no Host, so it works while the pod is still starting.
 * @module
 */

import { checkApiKey, DEEPSEEK_API_KEY, type ApiKeyCheck } from './api-key.ts'
import type { Vault } from './vault.ts'

/** Text of the panel in one language. */
export interface LoginText {
  title: string
  description: string
  placeholder: string
  save: string
  saveUnchecked: string
  checking: string
  signedIn: string
  replace: string
  signOut: string
  cancel: string
  getKey: string
  empty: string
  illegalCharacters: string
  rejected: string
  network: string
  server: (status: number) => string
  storeFailed: string
}

/** Built-in texts by language. */
export const LOGIN_TEXT: Record<'en' | 'zh', LoginText> = {
  en: {
    title: 'DeepSeek API key',
    description: 'The key is stored encrypted in this browser only and is sent only to api.deepseek.com.',
    placeholder: 'sk-…',
    save: 'Save',
    saveUnchecked: 'Save without checking',
    checking: 'Checking…',
    signedIn: 'Signed in with API key',
    replace: 'Replace',
    signOut: 'Sign out',
    cancel: 'Cancel',
    getKey: 'Get an API key',
    empty: 'Enter an API key.',
    illegalCharacters: 'The key contains spaces or characters an API key never has. Paste the key alone.',
    rejected: 'DeepSeek rejected this key. Check that it is copied completely and has not been deleted.',
    network: 'Could not reach api.deepseek.com, so the key was not checked. Check your network, or save it without checking.',
    server: status => `DeepSeek answered with an error (${status}), so the key was not checked. Try again later, or save it without checking.`,
    storeFailed: 'The key could not be stored in this browser.',
  },
  zh: {
    title: 'DeepSeek API Key',
    description: '密钥只加密保存在当前浏览器中，只会发送给 api.deepseek.com。',
    placeholder: 'sk-…',
    save: '保存',
    saveUnchecked: '不校验直接保存',
    checking: '正在校验…',
    signedIn: '已使用 API Key 登录',
    replace: '更换',
    signOut: '退出登录',
    cancel: '取消',
    getKey: '获取 API Key',
    empty: '请输入 API Key。',
    illegalCharacters: '密钥中含有空格或 API Key 不会出现的字符，请只粘贴密钥本身。',
    rejected: 'DeepSeek 拒绝了这个密钥。请确认复制完整，且该密钥没有被删除。',
    network: '无法连接 api.deepseek.com，密钥未经校验。请检查网络，或选择不校验直接保存。',
    server: status => `DeepSeek 返回错误（${status}），密钥未经校验。请稍后重试，或选择不校验直接保存。`,
    storeFailed: '无法在当前浏览器中保存密钥。',
  },
}

/** Where users create API keys. */
export const API_KEYS_PAGE = 'https://platform.deepseek.com/api_keys'

/** Options of {@link mountApiKeyLogin}. */
export interface LoginOptions {
  vault: Vault
  /** Panel text; chosen from `navigator.language` by default. */
  text?: LoginText
  /** Reference the key is stored under. */
  reference?: string
  /** Key check; {@link checkApiKey} by default. */
  check?: (key: string) => Promise<ApiKeyCheck>
  /** Called after a key was stored or removed. */
  onChange?: (signedIn: boolean) => void
}

function defaultText(): LoginText {
  const language = typeof navigator === 'undefined' ? 'en' : navigator.language
  return language.toLowerCase().startsWith('zh') ? LOGIN_TEXT.zh : LOGIN_TEXT.en
}

function failureText(text: LoginText, check: Exclude<ApiKeyCheck, { ok: true }>): string {
  switch (check.reason) {
    case 'empty': return text.empty
    case 'illegal-characters': return text.illegalCharacters
    case 'rejected': return text.rejected
    case 'network': return text.network
    case 'server': return text.server(check.status)
  }
}

/**
 * Render the panel into a container and keep it in step with the vault.
 * @param container - element the panel replaces the content of.
 * @param options - vault and texts.
 * @returns the function that removes the panel.
 */
export function mountApiKeyLogin(container: HTMLElement, options: LoginOptions): () => void {
  const { vault } = options
  const text = options.text ?? defaultText()
  const reference = options.reference ?? DEEPSEEK_API_KEY
  const check = options.check ?? (key => checkApiKey(key))
  const doc = container.ownerDocument
  let disposed = false
  let editing = false
  let busy = false
  let message: { text: string; uncheckedSave: boolean } | undefined
  let masked: string | undefined
  let draft = ''

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag)
    node.className = className
    if (content !== undefined) node.textContent = content
    return node
  }

  const store = async (key: string): Promise<void> => {
    try {
      await vault.set(reference, key.trim())
      editing = false
      draft = ''
      message = undefined
      options.onChange?.(true)
    } catch (error) {
      console.error('API key sign-in: storing the key failed', error)
      message = { text: text.storeFailed, uncheckedSave: false }
    }
  }

  const submit = async (unchecked: boolean): Promise<void> => {
    if (busy) return
    busy = true
    message = undefined
    render()
    try {
      if (unchecked) await store(draft)
      else {
        const result = await check(draft)
        if (result.ok) await store(draft)
        else message = { text: failureText(text, result), uncheckedSave: result.reason === 'network' || result.reason === 'server' }
      }
    } finally {
      busy = false
      await refresh()
    }
  }

  const signOut = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      await vault.unset(reference)
      options.onChange?.(false)
    } catch (error) {
      console.error('API key sign-in: removing the key failed', error)
      message = { text: text.storeFailed, uncheckedSave: false }
    } finally {
      busy = false
      await refresh()
    }
  }

  function render(): void {
    if (disposed) return
    const root = el('section', 'webdsh-apikey')
    root.append(el('h2', 'webdsh-apikey-title', text.title), el('p', 'webdsh-apikey-description', text.description))
    if (masked !== undefined && !editing) {
      const status = el('p', 'webdsh-apikey-status')
      status.append(el('span', 'webdsh-apikey-signed-in', text.signedIn), el('code', 'webdsh-apikey-masked', masked))
      const replace = el('button', 'webdsh-apikey-replace', text.replace)
      replace.type = 'button'
      replace.disabled = busy
      replace.onclick = () => { editing = true; message = undefined; render() }
      const out = el('button', 'webdsh-apikey-sign-out', text.signOut)
      out.type = 'button'
      out.disabled = busy
      out.onclick = () => { void signOut() }
      const actions = el('div', 'webdsh-apikey-actions')
      actions.append(replace, out)
      root.append(status, actions)
    } else {
      const form = el('form', 'webdsh-apikey-form')
      const input = el('input', 'webdsh-apikey-input')
      input.type = 'password'
      input.autocomplete = 'off'
      input.spellcheck = false
      input.placeholder = text.placeholder
      input.value = draft
      input.disabled = busy
      input.setAttribute('aria-label', text.title)
      input.oninput = () => { draft = input.value }
      const save = el('button', 'webdsh-apikey-save', busy ? text.checking : text.save)
      save.type = 'submit'
      save.disabled = busy
      form.onsubmit = (event) => { event.preventDefault(); void submit(false) }
      const actions = el('div', 'webdsh-apikey-actions')
      actions.append(save)
      if (message?.uncheckedSave === true) {
        const unchecked = el('button', 'webdsh-apikey-save-unchecked', text.saveUnchecked)
        unchecked.type = 'button'
        unchecked.disabled = busy
        unchecked.onclick = () => { void submit(true) }
        actions.append(unchecked)
      }
      if (masked !== undefined) {
        const cancel = el('button', 'webdsh-apikey-cancel', text.cancel)
        cancel.type = 'button'
        cancel.disabled = busy
        cancel.onclick = () => { editing = false; draft = ''; message = undefined; render() }
        actions.append(cancel)
      }
      form.append(input, actions)
      root.append(form)
      if (message !== undefined) {
        const error = el('p', 'webdsh-apikey-error', message.text)
        error.setAttribute('role', 'alert')
        root.append(error)
      }
      const link = el('a', 'webdsh-apikey-get-key', text.getKey)
      link.href = API_KEYS_PAGE
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      root.append(link)
    }
    container.replaceChildren(root)
  }

  async function refresh(): Promise<void> {
    try {
      const info = await vault.describe(reference)
      masked = info.configured ? info.masked : undefined
    } catch (error) {
      console.error('API key sign-in: reading the vault failed', error)
      masked = undefined
    }
    render()
  }

  const offChange = vault.onChange((change) => {
    if (change.space === 'reference' && change.name === reference && !busy) void refresh()
  })
  render()
  void refresh()
  return () => {
    disposed = true
    offChange()
    container.replaceChildren()
  }
}
