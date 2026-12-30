import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applyIdentity, clearIdentity, ensureHelper, globalGitConfig, HELPER_KEY, helperCommand, installHelper, isGitHub, serveHelper,
  SOCKET_FILE, type HelperRequest,
} from '../src/host/git.ts'

let home: string
let env: NodeJS.ProcessEnv
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'webdsh-github-'))
  env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
})
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

function credential(op: string, input: string): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    const child = execFile('git', ['credential', op], { env, cwd: home }, (error, stdout) => {
      resolve({ code: error === null ? 0 : Number((error as { code?: number }).code ?? 1), stdout })
    })
    child.stdin!.end(input)
  })
}

describe('the credential helper', () => {
  it('gives git the Host\'s answer for https://github.com, and nothing for other hosts', async () => {
    const dir = join(home, '.webdsh')
    const helper = await installHelper(dir)
    const requests: HelperRequest[] = []
    const server = await serveHelper(join(dir, SOCKET_FILE), async (request) => {
      requests.push(request)
      return request.op === 'get' && isGitHub(request.fields) ? { username: 'octo', password: 'gho_secret' } : {}
    })
    try {
      const config = globalGitConfig(env)
      await ensureHelper(config, helper)
      expect(await config.get(HELPER_KEY)).toBe(helperCommand(helper))
      const filled = await credential('fill', 'protocol=https\nhost=github.com\npath=octo/repo.git\n\n')
      expect(filled.code).toBe(0)
      expect(filled.stdout).toContain('username=octo\n')
      expect(filled.stdout).toContain('password=gho_secret\n')
      // (another host's credential config does not name the helper; git has no other way and fails)
      expect((await credential('fill', 'protocol=https\nhost=gitlab.com\n\n')).code).not.toBe(0)
      await credential('reject', 'protocol=https\nhost=github.com\nusername=octo\npassword=gho_secret\n\n')
      expect(requests.map(r => [r.op, r.fields.host])).toEqual([['get', 'github.com'], ['erase', 'github.com']])
    } finally {
      server.close()
    }
  })

  it('writes nothing without a Host', async () => {
    const dir = join(home, '.webdsh')
    const helper = await installHelper(dir)
    await ensureHelper(globalGitConfig(env), helper)
    expect((await credential('fill', 'protocol=https\nhost=github.com\n\n')).code).not.toBe(0)
  })

  it('is no secret on disk', async () => {
    const helper = await installHelper(join(home, '.webdsh'))
    expect(await readFile(helper, 'utf8')).not.toMatch(/gho_/u)
  })
})

describe("git's identity", () => {
  it("sets user.name and user.email where unset or the sign-in's, and leaves the user's own", async () => {
    const config = globalGitConfig(env)
    const owned = await applyIdentity(config, { name: 'Octo Cat', email: '7+octo@users.noreply.github.com' })
    expect(owned).toEqual({ name: 'Octo Cat', email: '7+octo@users.noreply.github.com' })
    expect(await config.get('user.name')).toBe('Octo Cat')
    // The user changes the email; another account signs in: the name follows it, the email stays the user's.
    await config.set('user.email', 'me@example.com')
    const next = await applyIdentity(config, { name: 'Hub', email: '8+hub@users.noreply.github.com' }, owned)
    expect(next).toEqual({ name: 'Hub' })
    expect(await config.get('user.email')).toBe('me@example.com')
    await clearIdentity(config, next)
    expect(await config.get('user.name')).toBeUndefined()
    expect(await config.get('user.email')).toBe('me@example.com')
  })
})
