/**
 * DeepSeek API key checks made from the page, before any Host runs.
 * @module
 */

/** The official DeepSeek API origin. */
export const DEEPSEEK_API_ORIGIN = 'https://api.deepseek.com'

/** Credential reference the DeepSeek model routes read the API key from. */
export const DEEPSEEK_API_KEY = 'DEEPSEEK_API_KEY'

/** Outcome of {@link checkApiKey}. */
export type ApiKeyCheck =
  | { ok: true }
  /** The key is malformed: `empty` after trimming, or it holds characters an HTTP header cannot carry. */
  | { ok: false; reason: 'empty' | 'illegal-characters' }
  /** The API answered 401 or 403: the key is wrong or revoked. */
  | { ok: false; reason: 'rejected'; status: number }
  /** The request did not reach the API (offline, blocked, DNS). */
  | { ok: false; reason: 'network'; message: string }
  /** The API answered with another failure; the key may be fine. */
  | { ok: false; reason: 'server'; status: number }

/**
 * Trim a pasted key and check that an HTTP header can carry it.
 * @param raw - the key as entered.
 * @returns the trimmed key, or the reason it is unusable.
 */
export function normalizeApiKey(raw: string): { ok: true; value: string } | { ok: false; reason: 'empty' | 'illegal-characters' } {
  const value = raw.trim()
  if (value.length === 0) return { ok: false, reason: 'empty' }
  // Visible ASCII only: header values cannot carry control characters, and a key never contains spaces or non-ASCII.
  if (!/^[\x21-\x7e]+$/u.test(value)) return { ok: false, reason: 'illegal-characters' }
  return { ok: true, value }
}

/**
 * Check a key against the API's model list, which costs nothing.
 * @param key - a normalized key.
 * @param options - origin of the API and the fetch to use.
 * @returns whether the API accepted the key, or why it could not tell.
 */
export async function checkApiKey(
  key: string,
  options: { origin?: string; fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<ApiKeyCheck> {
  const normalized = normalizeApiKey(key)
  if (!normalized.ok) return normalized
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  let response: Response
  try {
    response = await doFetch(`${options.origin ?? DEEPSEEK_API_ORIGIN}/models`, {
      headers: { authorization: `Bearer ${normalized.value}`, accept: 'application/json' },
      ...options.signal === undefined ? {} : { signal: options.signal },
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    return { ok: false, reason: 'network', message: error instanceof Error ? error.message : String(error) }
  }
  void response.body?.cancel()
  if (response.ok) return { ok: true }
  if (response.status === 401 || response.status === 403) return { ok: false, reason: 'rejected', status: response.status }
  return { ok: false, reason: 'server', status: response.status }
}
