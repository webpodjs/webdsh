/**
 * GitHub's device code flow (RFC 8628) and the account it signs in to. github.com's device endpoints send no CORS
 * headers, so the flow goes through the site's proxy (the Worker's /_auth/github, a copy of WebCode's), which also puts
 * the OAuth app's client id in; api.github.com sends CORS headers and is asked directly. Every request is the pod's
 * network, the browser's fetch().
 */

/**
 * The scopes asked for: repositories (clone, push), workflow files, and the account's emails and profile. VS Code's
 * GitHub extension asks for these four: a session of the account given to WebCode then matches its requests.
 */
export const SCOPES = ['repo', 'workflow', 'user:email', 'read:user']

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const API = 'https://api.github.com'

/** What GitHub answers the device code request with. */
export interface DeviceCode {
  readonly deviceCode: string
  /** What the user types at the verification page. */
  readonly userCode: string
  /** https://github.com/login/device */
  readonly verificationUri: string
  /** Seconds until the codes expire. */
  readonly expiresIn: number
  /** Seconds to wait between two polls. */
  readonly interval: number
}

/** The signed-in GitHub user. */
export interface GitHubUser {
  readonly id: number
  readonly login: string
  readonly name?: string
  /** The public email address of the profile, when it has one. */
  readonly email?: string
}

/** A failure of the flow, with GitHub's error code where it gave one. */
export class DeviceFlowError extends Error {
  constructor(readonly code: string, message?: string) {
    super(message ?? code)
    this.name = 'DeviceFlowError'
  }
}

/** The user's token was refused (revoked, expired): HTTP 401. */
export class TokenRejectedError extends Error {
  constructor() {
    super('GitHub refused the token')
    this.name = 'TokenRejectedError'
  }
}

/** Options shared by the flow's calls. */
export interface FlowOptions {
  /** The proxy's base, such as https://dsh.webpod.top/_auth/github. */
  readonly endpoint: string
  readonly fetch?: typeof fetch
  readonly signal?: AbortSignal
}

async function post(options: FlowOptions, path: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  const doFetch = options.fetch ?? fetch
  const res = await doFetch(options.endpoint.replace(/\/+$/u, '') + path, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    ...options.signal === undefined ? {} : { signal: options.signal },
  })
  let data: Record<string, unknown>
  try {
    data = await res.json() as Record<string, unknown>
  } catch {
    throw new DeviceFlowError('bad_response', `GitHub sign-in: HTTP ${res.status} without JSON`)
  }
  if (!res.ok && typeof data.error !== 'string') throw new DeviceFlowError('http_' + res.status, `GitHub sign-in: HTTP ${res.status}`)
  return data
}

/**
 * Asks for a device code and the code the user types.
 * @param options - the proxy and the fetch to use.
 * @returns the codes.
 */
export async function requestDeviceCode(options: FlowOptions): Promise<DeviceCode> {
  // (the proxy sets the client id)
  const data = await post(options, '/login/device/code', { client_id: 'webdsh', scope: SCOPES.join(' ') })
  if (typeof data.error === 'string') throw new DeviceFlowError(data.error, String(data.error_description ?? data.error))
  if (typeof data.device_code !== 'string' || typeof data.user_code !== 'string' || typeof data.verification_uri !== 'string') {
    throw new DeviceFlowError('bad_response', 'GitHub sign-in: no device code in the answer')
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: typeof data.expires_in === 'number' ? data.expires_in : 900,
    interval: typeof data.interval === 'number' ? data.interval : 5,
  }
}

/** Waits `ms`, or rejects when the signal aborts. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    const abort = (): void => { clearTimeout(timer); reject(signal!.reason) }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/**
 * Polls until the user has entered the code and authorized the app.
 * @param code - the device code.
 * @param options - the proxy, the fetch, the signal that stops the polls; `sleep` for tests.
 * @returns the access token and the scopes GitHub granted.
 */
export async function pollAccessToken(
  code: DeviceCode,
  options: FlowOptions & { readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; readonly now?: () => number },
): Promise<{ readonly token: string; readonly scopes: readonly string[] }> {
  const sleep = options.sleep ?? delay
  const now = options.now ?? Date.now
  const deadline = now() + code.expiresIn * 1000
  let interval = code.interval
  for (;;) {
    await sleep(interval * 1000, options.signal)
    if (now() > deadline) throw new DeviceFlowError('expired_token', 'The code expired before it was entered')
    const data = await post(options, '/login/oauth/access_token', { client_id: 'webdsh', device_code: code.deviceCode, grant_type: DEVICE_GRANT })
    if (typeof data.access_token === 'string' && data.access_token.length > 0) {
      const scopes = typeof data.scope === 'string' ? data.scope.split(/[,\s]+/u).filter(Boolean) : []
      return { token: data.access_token, scopes }
    }
    switch (data.error) {
      case 'authorization_pending':
        continue
      case 'slow_down':
        interval = typeof data.interval === 'number' ? data.interval : interval + 5
        continue
      default:
        throw new DeviceFlowError(typeof data.error === 'string' ? data.error : 'bad_response', String(data.error_description ?? data.error ?? 'no token in the answer'))
    }
  }
}

/**
 * The token's user.
 * @param token - an access token.
 * @param options - the fetch and the signal.
 * @returns the user.
 * @throws TokenRejectedError when GitHub answers 401.
 */
export async function fetchUser(token: string, options: Pick<FlowOptions, 'fetch' | 'signal'> = {}): Promise<GitHubUser> {
  const doFetch = options.fetch ?? fetch
  const res = await doFetch(API + '/user', {
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' },
    ...options.signal === undefined ? {} : { signal: options.signal },
  })
  if (res.status === 401) throw new TokenRejectedError()
  if (!res.ok) throw new DeviceFlowError('http_' + res.status, `api.github.com/user: HTTP ${res.status}`)
  const data = await res.json() as Record<string, unknown>
  if (typeof data.login !== 'string' || typeof data.id !== 'number') throw new DeviceFlowError('bad_response', 'api.github.com/user: no login')
  return {
    id: data.id,
    login: data.login,
    ...typeof data.name === 'string' && data.name.length > 0 ? { name: data.name } : {},
    ...typeof data.email === 'string' && data.email.length > 0 ? { email: data.email } : {},
  }
}

/**
 * The identity git commits with: the profile's name (else the login) and its public email, else GitHub's no-reply
 * address of the account, which keeps a private address out of the commits (and out of a push GitHub would refuse
 * for exposing it).
 * @param user - the GitHub user.
 * @returns user.name and user.email.
 */
export function gitIdentity(user: GitHubUser): { readonly name: string; readonly email: string } {
  return { name: user.name ?? user.login, email: user.email ?? `${user.id}+${user.login}@users.noreply.github.com` }
}
