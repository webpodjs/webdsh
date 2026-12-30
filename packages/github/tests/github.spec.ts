import { describe, expect, it } from 'vitest'
import { DeviceFlowError, fetchUser, gitIdentity, pollAccessToken, requestDeviceCode, TokenRejectedError } from '../src/host/github.ts'

type Call = { url: string; body: string; headers: Record<string, string> }

/** A fetch that answers each call with the next of `answers` (status, JSON) and records the calls. */
function fakeFetch(answers: [number, unknown][]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const f = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? ''), headers: Object.fromEntries(new Headers(init?.headers).entries()) })
    const [status, body] = answers.shift() ?? [500, { error: 'no more answers' }]
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { fetch: f as typeof fetch, calls }
}

const endpoint = 'https://dsh.example/_auth/github/'
const code = { deviceCode: 'dc', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 }

describe('device code flow', () => {
  it('asks the proxy for a code with the scopes', async () => {
    const { fetch, calls } = fakeFetch([[200, { device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 899, interval: 5 }]])
    expect(await requestDeviceCode({ endpoint, fetch })).toEqual({ ...code, expiresIn: 899 })
    expect(calls[0]!.url).toBe('https://dsh.example/_auth/github/login/device/code')
    expect(new URLSearchParams(calls[0]!.body).get('scope')).toBe('repo workflow user:email read:user')
    expect(calls[0]!.headers.accept).toBe('application/json')
  })

  it('says when the site has no client id', async () => {
    const { fetch } = fakeFetch([[503, { error: 'not_configured', error_description: 'not configured' }]])
    await expect(requestDeviceCode({ endpoint, fetch })).rejects.toMatchObject({ code: 'not_configured' })
  })

  it('polls past pending and slow_down, at the interval GitHub asks for', async () => {
    const { fetch, calls } = fakeFetch([
      [200, { error: 'authorization_pending' }],
      [200, { error: 'slow_down', interval: 10 }],
      [200, { access_token: 'gho_x', token_type: 'bearer', scope: 'repo,workflow' }],
    ])
    const waits: number[] = []
    const result = await pollAccessToken(code, { endpoint, fetch, sleep: async (ms) => { waits.push(ms) }, now: () => 0 })
    expect(result).toEqual({ token: 'gho_x', scopes: ['repo', 'workflow'] })
    expect(waits).toEqual([5000, 5000, 10000])
    expect(new URLSearchParams(calls[2]!.body).get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code')
    expect(calls[2]!.url).toBe('https://dsh.example/_auth/github/login/oauth/access_token')
  })

  it('fails on a denial and on an expired code', async () => {
    const denied = fakeFetch([[200, { error: 'access_denied' }]])
    await expect(pollAccessToken(code, { endpoint, fetch: denied.fetch, sleep: async () => {}, now: () => 0 })).rejects.toMatchObject({ code: 'access_denied' })
    let t = 0
    const pending = fakeFetch([[200, { error: 'authorization_pending' }]])
    await expect(pollAccessToken({ ...code, expiresIn: 1 }, { endpoint, fetch: pending.fetch, sleep: async () => { t += 2000 }, now: () => t }))
      .rejects.toBeInstanceOf(DeviceFlowError)
  })

  it('stops when its signal aborts', async () => {
    const abort = new AbortController()
    const { fetch } = fakeFetch([])
    const polling = pollAccessToken(code, { endpoint, fetch, signal: abort.signal })
    abort.abort(new Error('cancelled'))
    await expect(polling).rejects.toThrow('cancelled')
  })
})

describe('the account', () => {
  it('reads the user with the token', async () => {
    const { fetch, calls } = fakeFetch([[200, { id: 7, login: 'octo', name: 'Octo Cat', email: null }]])
    expect(await fetchUser('gho_x', { fetch })).toEqual({ id: 7, login: 'octo', name: 'Octo Cat' })
    expect(calls[0]!.url).toBe('https://api.github.com/user')
    expect(calls[0]!.headers.authorization).toBe('Bearer gho_x')
  })

  it('tells a refused token apart', async () => {
    const { fetch } = fakeFetch([[401, { message: 'Bad credentials' }]])
    await expect(fetchUser('gho_x', { fetch })).rejects.toBeInstanceOf(TokenRejectedError)
  })

  it("commits with the profile's name and public email, else the login and the no-reply address", () => {
    expect(gitIdentity({ id: 7, login: 'octo', name: 'Octo Cat', email: 'octo@example.com' })).toEqual({ name: 'Octo Cat', email: 'octo@example.com' })
    expect(gitIdentity({ id: 7, login: 'octo' })).toEqual({ name: 'octo', email: '7+octo@users.noreply.github.com' })
  })
})
