import { describe, expect, it } from 'vitest'
import { accountModel, AccountStore, ACCOUNT_KEY, type AccountsRemoteClient } from '../src/client/account.ts'
import { CloneError, cloneRepository, filterRepos, freeFolder, listRepos, parseRepoInput, type ClonePod } from '../src/client/repos.ts'
import { present } from '../src/host/present.ts'
import type { GitHubAccountView } from '../src/host/account.ts'

const entry = (view: GitHubAccountView) => ({
  key: ACCOUNT_KEY, copy: {} as never, display: present(view),
  ...view.operation === undefined ? {} : {
    operation: { id: view.operation.id, ...view.operation.authorizationUrl === undefined ? {} : { authorizationUrl: view.operation.authorizationUrl } },
  },
})
const op = (phase: string, extra: object = {}) => ({ id: 'op1' as never, kind: 'connect' as const, phase: phase as never, cancellable: true, ...extra })

describe('the account card reads the Host half', () => {
  it('waits for the code it shows', () => {
    const view: GitHubAccountView = {
      account: { state: 'signed-out', code: 'ABCD-1234' },
      operation: op('waiting-user', { authorizationUrl: 'https://github.com/login/device' }),
    }
    expect(accountModel(entry(view), true)).toEqual({ kind: 'waiting', code: 'ABCD-1234', url: 'https://github.com/login/device', operation: 'op1' })
  })

  it('shows the steps around it as busy', () => {
    const model = accountModel(entry({ account: { state: 'signed-out' }, operation: op('requesting') }), true)
    expect(model).toMatchObject({ kind: 'busy', cancellable: true, operation: 'op1', status: { en: 'Getting a code' } })
  })

  it('tells signed-out, signed-in and rejected apart', () => {
    expect(accountModel(entry({ account: { state: 'signed-out' } }), true)).toEqual({ kind: 'signed-out' })
    expect(accountModel(entry({ account: { state: 'signed-in', login: 'octo', verified: true } }), true))
      .toMatchObject({ kind: 'signed-in', status: { en: 'Signed in as octo' } })
    expect(accountModel(entry({ account: { state: 'rejected', login: 'octo' } }), true)).toMatchObject({ kind: 'rejected' })
    expect(accountModel(entry({ account: { state: 'unknown' } }), true)).toEqual({ kind: 'checking' })
  })

  it('carries a failure', () => {
    const view: GitHubAccountView = { account: { state: 'signed-out' }, result: { id: 'op1' as never, kind: 'connect', outcome: 'failed', failure: 'expired' } }
    expect(accountModel(entry(view), true)).toMatchObject({ kind: 'signed-out', failure: { en: 'The code expired. Sign in again.' } })
  })

  it('has nothing to show without the Host', () => {
    expect(accountModel(undefined, true)).toEqual({ kind: 'unavailable' })
    expect(accountModel(entry({ account: { state: 'signed-out' } }), false)).toEqual({ kind: 'unavailable' })
  })

  it('follows the stream, starts and cancels on the registry, and times the code from when it first shows', async () => {
    const views: GitHubAccountView[] = [
      { account: { state: 'signed-out' } },
      { account: { state: 'signed-out', code: 'C-1' }, operation: op('waiting-user', { authorizationUrl: 'https://github.com/login/device' }) },
      { account: { state: 'signed-out', code: 'C-1' }, operation: op('waiting-user', { authorizationUrl: 'https://github.com/login/device' }) },
    ]
    const calls: unknown[][] = []
    let time = 1000
    const remote: AccountsRemoteClient = {
      connectorAccounts: {
        watch: () => undefined,
        start: async (...args) => { calls.push(['start', ...args]); return 'op1' as never },
        cancel: async (...args) => { calls.push(['cancel', ...args]) },
      },
      $stream: <T,>() => {
        let i = 0
        return {
          [Symbol.asyncIterator]: () => ({
            next: async () => {
              await new Promise(r => setTimeout(r, 1))
              time += 500
              return i < views.length
                ? { done: false, value: { value: { accounts: [entry(views[i++]!)] } as T, accept: () => {} } }
                : { done: true, value: undefined }
            },
          }),
          dispose: async () => {},
        } as never
      },
    }
    const store = new AccountStore(remote, () => time)
    const seen: unknown[] = []
    store.subscribe(() => { const { model, codeShownAt } = store.getSnapshot(); seen.push([model.kind, codeShownAt]) })
    await new Promise(r => setTimeout(r, 30))
    // (the same code keeps the time it was first shown)
    expect(seen).toEqual([['signed-out', undefined], ['waiting', 2000], ['waiting', 2000]])
    await store.start('connect')
    expect(calls).toEqual([['start', ACCOUNT_KEY, 'connect']])
  })
})

describe('repositories', () => {
  it('reads what the user names', () => {
    expect(parseRepoInput('octo/hello-world')).toEqual({ url: 'https://github.com/octo/hello-world.git', name: 'hello-world', label: 'octo/hello-world' })
    expect(parseRepoInput(' https://github.com/octo/hello.git ')).toMatchObject({ url: 'https://github.com/octo/hello.git', name: 'hello' })
    expect(parseRepoInput('https://github.com/octo/hello/tree/main/src')).toMatchObject({ url: 'https://github.com/octo/hello.git' })
    expect(parseRepoInput('git@github.com:octo/hello.git')).toMatchObject({ url: 'https://github.com/octo/hello.git' })
    expect(parseRepoInput('https://gitlab.com/group/sub/proj.git')).toEqual({ url: 'https://gitlab.com/group/sub/proj.git', name: 'proj', label: 'gitlab.com/group/sub/proj.git' })
    for (const no of ['', 'hello', 'http://github.com/a/b', 'https://u:p@github.com/a/b', 'a/..', 'https://example.com/']) {
      expect(parseRepoInput(no), no).toBeUndefined()
    }
  })

  it('filters the list', () => {
    const repos = [{ fullName: 'octo/One', name: 'One', private: false, cloneUrl: 'x' }, { fullName: 'acme/two', name: 'two', private: true, cloneUrl: 'y' }]
    expect(filterRepos(repos, 'one').map(r => r.name)).toEqual(['One'])
    expect(filterRepos(repos, ' ')).toBe(repos)
  })

  it("lists the account's repositories, a page at a time", async () => {
    const urls: string[] = []
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ full_name: `o/r${i}`, name: `r${i}`, clone_url: `https://github.com/o/r${i}.git`, private: i === 0, description: i === 1 ? 'd' : null }))
    const pages = [page(100), page(3)]
    const fetcher = (async (url: string, init: RequestInit) => {
      urls.push(url)
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer t0ken')
      return new Response(JSON.stringify(pages.shift()), { status: 200 })
    }) as unknown as typeof fetch
    const repos = await listRepos('t0ken', undefined, fetcher)
    expect(repos).toHaveLength(103)
    expect(repos[0]).toEqual({ fullName: 'o/r0', name: 'r0', private: true, cloneUrl: 'https://github.com/o/r0.git' })
    expect(repos[1]?.description).toBe('d')
    expect(urls.map(u => new URL(u).searchParams.get('page'))).toEqual(['1', '2'])
    await expect(listRepos('t', undefined, (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch)).rejects.toThrow('401')
  })
})

/** A pod whose git writes `stderr` and exits with `code`. */
function fakePod(existing: string[], stderr: string[], code: number) {
  const files = new Set(existing)
  const spawned: unknown[][] = []
  const killed: string[] = []
  const pod: ClonePod = {
    spawn(command, args, options) {
      spawned.push([command, args, options])
      files.add(args.at(-1)!)
      const encoder = new TextEncoder()
      return {
        stderr: new ReadableStream({ start(c) { for (const s of stderr) c.enqueue(encoder.encode(s)); c.close() } }),
        exit: new Promise(r => setTimeout(() => { r({ code: killed.length > 0 ? null : code }) }, 5)),
        kill: async (signal = 'SIGTERM') => { killed.push(signal) },
      }
    },
    fs: {
      stat: async (path) => { if (!files.has(path)) throw Object.assign(new Error('no'), { code: 'ENOENT' }) },
      rm: async (path) => { files.delete(path) },
    },
  }
  return { pod, files, spawned, killed }
}

describe('the clone', () => {
  it('takes a free folder', async () => {
    const { pod } = fakePod(['/workspace/hello', '/workspace/hello-2'], [], 0)
    expect(await freeFolder(pod, 'hello')).toBe('/workspace/hello-3')
    expect(await freeFolder(pod, 'other')).toBe('/workspace/other')
  })

  it("runs git in the pod and reports git's lines", async () => {
    const { pod, spawned, files } = fakePod([], ['Cloning into \'x\'...\n', 'Receiving objects:  50% (1/2)\rReceiving objects: 100% (2/2), done.\n'], 0)
    const lines: string[] = []
    await cloneRepository(pod, 'https://github.com/o/x.git', '/workspace/x', { progress: (l) => { lines.push(l) } })
    expect(spawned).toEqual([['git', ['clone', '--progress', '--', 'https://github.com/o/x.git', '/workspace/x'], { cwd: '/workspace', env: { HOME: '/root' } }]])
    expect(lines).toEqual(["Cloning into 'x'...", 'Receiving objects:  50% (1/2)', 'Receiving objects: 100% (2/2), done.'])
    expect(files.has('/workspace/x')).toBe(true)
  })

  it("fails with git's own words and leaves no folder", async () => {
    const { pod, files } = fakePod([], ["Cloning into 'x'...\n", 'remote: Repository not found.\nfatal: repository not found\n'], 128)
    const clone = cloneRepository(pod, 'https://github.com/o/x.git', '/workspace/x')
    await expect(clone).rejects.toThrow(CloneError)
    await expect(clone).rejects.toThrow('remote: Repository not found.\nfatal: repository not found')
    expect(files.has('/workspace/x')).toBe(false)
  })

  it('stops when aborted, and leaves no folder', async () => {
    const { pod, files, killed } = fakePod([], [], 0)
    const abort = new AbortController()
    const clone = cloneRepository(pod, 'https://github.com/o/x.git', '/workspace/x', { signal: abort.signal })
    abort.abort()
    await expect(clone).rejects.toThrow()
    expect(killed).toEqual(['SIGTERM'])
    expect(files.has('/workspace/x')).toBe(false)
  })
})
