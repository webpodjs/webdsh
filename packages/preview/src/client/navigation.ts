/** Address-bar input and the history of one preview tab. */
import { isLoopbackHost } from '../address.ts'

/** Longest accepted address; it bounds what a tab keeps. */
export const MAX_ADDRESS_LENGTH = 16 * 1024
/** Most history entries a tab keeps. */
export const MAX_HISTORY = 50

/** Why an address was refused. */
export type AddressFailure = 'empty' | 'invalid' | 'protocol' | 'credentials' | 'application-origin'

/** Parsed address-bar input. */
export type AddressResult = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: AddressFailure }

/**
 * Parse address-bar input. Without a scheme, a loopback host gets `http:` and any other `https:`.
 * @param input - typed or opened address.
 * @param applicationOrigin - the page's own origin, which a tab may not show.
 * @returns the canonical URL or why it was refused.
 */
export function parseAddress(input: string, applicationOrigin?: string): AddressResult {
  const trimmed = input.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (trimmed.length > MAX_ADDRESS_LENGTH) return { ok: false, reason: 'invalid' }
  const explicitScheme = /^[A-Za-z][A-Za-z\d+.-]*:(?!\d+(?:[/?#]|$))/u.test(trimmed)
  let url: URL
  try {
    if (explicitScheme) url = new URL(trimmed)
    else {
      url = new URL(`https://${trimmed}`)
      if (isLoopbackHost(url.hostname)) url = new URL(`http://${trimmed}`)
    }
  } catch { return { ok: false, reason: 'invalid' } }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'protocol' }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' }
  if (applicationOrigin !== undefined && url.origin === applicationOrigin) return { ok: false, reason: 'application-origin' }
  return { ok: true, url: url.href }
}

/** A tab's history: the addresses it was sent to, and which one it shows. */
export interface History {
  readonly entries: readonly string[]
  /** -1 while empty. */
  readonly index: number
  /** Incremented by every load, a reload too, so the frame loads again. */
  readonly revision: number
}

/** History before any address. */
export const EMPTY_HISTORY: History = { entries: [], index: -1, revision: 0 }

/** @returns the shown address, if any. */
export function current(history: History): string | undefined {
  return history.index < 0 ? undefined : history.entries[history.index]
}

/**
 * Go to an address; the same address as the current one reloads it.
 * @param history - before.
 * @param url - parsed address.
 * @returns after; forward entries are dropped and the oldest go past {@link MAX_HISTORY}.
 */
export function navigate(history: History, url: string): History {
  if (current(history) === url) return reload(history)
  const entries = [...history.entries.slice(0, history.index + 1), url].slice(-MAX_HISTORY)
  return { entries, index: entries.length - 1, revision: history.revision + 1 }
}

/** @returns the history one entry back, or the same one at its start. */
export function back(history: History): History {
  return history.index > 0 ? { ...history, index: history.index - 1, revision: history.revision + 1 } : history
}

/** @returns the history one entry forward, or the same one at its end. */
export function forward(history: History): History {
  return history.index < history.entries.length - 1 ? { ...history, index: history.index + 1, revision: history.revision + 1 } : history
}

/** @returns the same entry, loaded again. */
export function reload(history: History): History {
  return history.index < 0 ? history : { ...history, revision: history.revision + 1 }
}
