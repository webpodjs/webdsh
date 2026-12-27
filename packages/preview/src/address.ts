/** Loopback addresses of the pod and their preview URLs. */

/** A loopback HTTP(S) address split into the pod port and the part after the authority. */
export interface LoopbackTarget {
  readonly port: number
  /** Path, query and fragment, starting with `/`. */
  readonly rest: string
}

const IPV4_LOOPBACK = /^127(?:\.\d{1,3}){3}$/u

/**
 * Whether a URL host name names the pod's own machine.
 * @param hostname - `URL.hostname`, lower-case, IPv6 in brackets.
 * @returns true for localhost, its subdomains, 127.0.0.0/8, ::1 and 0.0.0.0.
 */
export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost')
    || IPV4_LOOPBACK.test(hostname) || hostname === '[::1]' || hostname === '0.0.0.0'
}

/**
 * Parse an HTTP(S) URL that points at a port of the pod.
 * @param url - absolute URL.
 * @returns the port and the rest of the URL, or undefined for any other URL.
 */
export function parseLoopbackUrl(url: string): LoopbackTarget | undefined {
  let parsed: URL
  try { parsed = new URL(url) } catch { return undefined }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
  if (parsed.username !== '' || parsed.password !== '') return undefined
  if (!isLoopbackHost(parsed.hostname)) return undefined
  const port = parsed.port === '' ? (parsed.protocol === 'https:' ? 443 : 80) : Number(parsed.port)
  return { port, rest: `${parsed.pathname}${parsed.search}${parsed.hash}` }
}

/**
 * Place the rest of a loopback URL under the URL a preview of its port is served at.
 * @param previewBase - URL from `pod.net.expose(port)`, the root of the port's preview.
 * @param rest - path, query and fragment, starting with `/`.
 * @returns the preview URL of that resource.
 */
export function previewUrl(previewBase: string, rest: string): string {
  const base = new URL(previewBase)
  const prefix = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  const target = new URL(rest, base.origin)
  return `${base.origin}${prefix}${target.pathname.slice(1)}${target.search}${target.hash}`
}

/**
 * The address a preview of a port shows: always `http://localhost:<port><path>`.
 * @param port - TCP port in the pod.
 * @param path - path with optional query, starting with `/`.
 * @returns the loopback URL.
 */
export function loopbackUrl(port: number, path: string): string {
  return new URL(path, `http://localhost:${port}`).href
}
