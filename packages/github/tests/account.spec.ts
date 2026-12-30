import { describe, expect, it } from 'vitest'
import { GitHubAccountSource, type AccountStore, type GitSync, type StoredAccount } from '../src/host/account.ts'
import { present } from '../src/host/present.ts'

function memoryStore(initial?: StoredAccount): AccountStore & { value: StoredAccount | undefined } {
  return {
    value: initial,
    async read() { return this.value },
    async write(account) { this.value = account },
  }
}

function recordingGit(): GitSync & { calls: unknown[][] } {
  const calls: unknown[][] = []
  return {
    calls,
    async signedIn(identity, previous) { calls.push(['in', identity, previous]); return identity },
    async signedOut(owned) { calls.push(['out', owned]) },
  }
}

/** Routes by path: the proxy's two endpoints and api.github.com/user. */
function github(handlers: Record<string, () => [number, unknown]>): typeof fetch {
  return (async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname.replace(/^\/_auth\/github/u, '')
    const handler = handlers[path]
    if (handler === undefined) throw new TypeError('fetch failed')
    const [status, body] = handler()
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
}

const user = { id: 7, login: 'octo', name: 'Octo Cat' }
const stored: StoredAccount = { token: 'gho_old', scopes: ['repo'], user, git: { name: 'Octo Cat' } }

/** Waits until the source has no operation running. */
async function settled(source: GitHubAccountSource): Promise<void> {
  for (let i = 0; i < 100 && source.snapshot().operation !== undefined; i++) await new Promise(r => setTimeout(r, 1))
}

describe('the GitHub account', () => {
  it('signs in with the device code flow, showing the code while it waits', async () => {
    const store = memoryStore()
    const git = recordingGit()
    let polls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const source = new GitHubAccountSource({
      store, git, endpoint: 'https://dsh.example/_auth/github',
      sleep: async () => { if (polls === 0) await gate },
      fetch: github({
        '/login/device/code': () => [200, { device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }],
        '/login/oauth/access_token': () => (polls++ === 0 ? [200, { error: 'authorization_pending' }] : [200, { access_token: 'gho_new', scope: 'repo,workflow' }]),
        '/user': () => [200, user],
      }),
    })
    const changes: string[] = []
    source.observe(() => { changes.push(source.snapshot().operation?.phase ?? 'idle') })
    const id = source.start('connect')
    for (let i = 0; i < 100 && source.snapshot().operation?.phase !== 'waiting-user'; i++) await new Promise(r => setTimeout(r, 1))
    const waiting = source.snapshot()
    expect(waiting.operation).toMatchObject({ id, kind: 'connect', phase: 'waiting-user', cancellable: true, authorizationUrl: 'https://github.com/login/device' })
    expect(waiting.account.code).toBe('ABCD-1234')
    expect(present(waiting)).toMatchObject({ phase: 'connecting', status: { en: 'Enter the code on GitHub' }, detail: { en: 'ABCD-1234' } })
    release()
    await settled(source)
    expect(source.snapshot()).toMatchObject({ account: { state: 'signed-in', login: 'octo', verified: true }, result: { id, kind: 'connect', outcome: 'succeeded' } })
    expect(store.value).toMatchObject({ token: 'gho_new', scopes: ['repo', 'workflow'], user, git: { name: 'Octo Cat', email: '7+octo@users.noreply.github.com' } })
    expect(git.calls).toEqual([['in', { name: 'Octo Cat', email: '7+octo@users.noreply.github.com' }, undefined]])
    expect(changes).toContain('waiting-user')
    expect(await source.credentials()).toEqual({ username: 'octo', password: 'gho_new' })
    expect(present(source.snapshot())).toMatchObject({ phase: 'connected', status: { en: 'Signed in as octo' } })
  })

  it('cancels a sign-in that waits for the user', async () => {
    const store = memoryStore()
    const source = new GitHubAccountSource({
      store, git: recordingGit(), endpoint: 'https://dsh.example/_auth/github',
      fetch: github({ '/login/device/code': () => [200, { device_code: 'dc', user_code: 'C', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }] }),
    })
    const id = source.start('connect')
    for (let i = 0; i < 100 && source.snapshot().operation?.phase !== 'waiting-user'; i++) await new Promise(r => setTimeout(r, 1))
    await source.cancel(id)
    await settled(source)
    expect(source.snapshot().result).toMatchObject({ id, outcome: 'cancelled' })
    expect(store.value).toBeUndefined()
  })

  it('reports a denied sign-in', async () => {
    const source = new GitHubAccountSource({
      store: memoryStore(), git: recordingGit(), endpoint: 'https://dsh.example/_auth/github', sleep: async () => {},
      fetch: github({
        '/login/device/code': () => [200, { device_code: 'dc', user_code: 'C', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }],
        '/login/oauth/access_token': () => [200, { error: 'access_denied' }],
      }),
    })
    source.start('connect')
    await settled(source)
    expect(source.snapshot().result).toMatchObject({ outcome: 'failed', failure: 'denied' })
    source.refresh()
    await settled(source)
    expect(present(source.snapshot())).toMatchObject({ phase: 'disconnected', connect: { kind: 'start', operation: 'connect' } })
  })

  it('checks the kept account: signed out, rejected, offline', async () => {
    const out = new GitHubAccountSource({ store: memoryStore(), git: recordingGit(), endpoint: 'x', fetch: github({}) })
    out.refresh()
    await settled(out)
    expect(out.snapshot().account).toEqual({ state: 'signed-out' })

    const rejected = new GitHubAccountSource({ store: memoryStore(stored), git: recordingGit(), endpoint: 'x', fetch: github({ '/user': () => [401, {}] }) })
    rejected.refresh()
    await settled(rejected)
    expect(rejected.snapshot().account).toEqual({ state: 'rejected', login: 'octo' })
    expect(present(rejected.snapshot()).phase).toBe('disconnected')

    const offline = new GitHubAccountSource({ store: memoryStore(stored), git: recordingGit(), endpoint: 'x', fetch: github({}) })
    offline.refresh()
    await settled(offline)
    expect(offline.snapshot().account).toMatchObject({ state: 'signed-in', login: 'octo', verified: false })
    expect(offline.snapshot().result).toBeUndefined()
  })

  it("brings git's identity up to date once per Host, and when the account changed", async () => {
    const store = memoryStore(stored)
    const git = recordingGit()
    let profile: typeof user & { email?: string } = user
    const source = new GitHubAccountSource({ store, git, endpoint: 'x', fetch: github({ '/user': () => [200, profile] }) })
    source.refresh()
    await settled(source)
    source.refresh()
    await settled(source)
    expect(git.calls).toHaveLength(1)
    profile = { ...user, email: 'octo@example.com' }
    source.refresh()
    await settled(source)
    expect(git.calls).toHaveLength(2)
    expect(store.value?.user.email).toBe('octo@example.com')
  })

  it("signs out: the record goes, and the identity the sign-in set", async () => {
    const store = memoryStore(stored)
    const git = recordingGit()
    const source = new GitHubAccountSource({ store, git, endpoint: 'x', fetch: github({}) })
    source.start('disconnect')
    await settled(source)
    expect(store.value).toBeUndefined()
    expect(git.calls).toEqual([['out', { name: 'Octo Cat' }]])
    expect(source.snapshot()).toMatchObject({ account: { state: 'signed-out' }, result: { kind: 'disconnect', outcome: 'succeeded' } })
    expect(await source.credentials()).toBeUndefined()
  })

  it('runs one operation at a time', async () => {
    const source = new GitHubAccountSource({ store: memoryStore(stored), git: recordingGit(), endpoint: 'x', fetch: github({ '/user': () => [200, user] }) })
    const id = source.start('check')
    expect(source.start('check')).toBe(id)
    expect(() => source.start('disconnect')).toThrow()
    await settled(source)
  })
})
