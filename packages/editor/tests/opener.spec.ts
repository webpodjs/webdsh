import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMMAND_FILE, EXIT, installCommand, resolveTarget, serveOpener, SOCKET_FILE, withFirst, type OpenRequest } from '../src/host/opener.ts'
import { isOpenMessage, openMessage } from '../src/shared.ts'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'webdsh-editor-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

describe('resolveTarget', () => {
  it('takes a path relative to where the command ran, and an absolute one', async () => {
    await mkdir(join(dir, 'a'))
    await writeFile(join(dir, 'a', 'f.yml'), 'x: 1\n')
    expect(await resolveTarget('f.yml', join(dir, 'a'))).toEqual({ path: join(dir, 'a', 'f.yml') })
    expect(await resolveTarget(join(dir, 'a', '..', 'a', 'f.yml'), '/')).toEqual({ path: join(dir, 'a', 'f.yml') })
  })

  it('takes a file: URL', async () => {
    await writeFile(join(dir, 'f.txt'), '')
    expect(await resolveTarget(pathToFileURL(join(dir, 'f.txt')).href, '/')).toEqual({ path: join(dir, 'f.txt') })
  })

  it('refuses other URLs, missing files and folders', async () => {
    expect(await resolveTarget('https://example.com/', dir)).toMatchObject({ code: EXIT.unsupported })
    expect(await resolveTarget('missing.txt', dir)).toMatchObject({ code: EXIT.missing })
    expect(await resolveTarget('.', dir)).toMatchObject({ code: EXIT.failed })
  })
})

describe('withFirst', () => {
  it('puts the directory first, once', () => {
    expect(withFirst('/usr/bin:/x:/bin', '/x')).toBe('/x:/usr/bin:/bin')
    expect(withFirst(undefined, '/x')).toBe('/x')
  })
})

describe('the command', () => {
  const run = (bin: string, args: string[], cwd: string) => new Promise<{ code: number; stderr: string }>((resolve) => {
    execFile(process.execPath, [join(bin, COMMAND_FILE), ...args], { cwd }, (error, _stdout, stderr) => {
      resolve({ code: error === null ? 0 : (error as { code?: number }).code ?? -1, stderr })
    })
  })

  it('asks the Host over the socket, and exits with its answer', async () => {
    const bin = await installCommand(dir)
    const requests: OpenRequest[] = []
    const server = await serveOpener(join(dir, SOCKET_FILE), async (request) => {
      requests.push(request)
      return request.target === 'bad' ? { code: EXIT.missing, error: 'no such file: bad' } : {}
    })
    try {
      expect(await run(bin, ['notes.md'], dir)).toEqual({ code: 0, stderr: '' })
      expect(requests).toEqual([{ target: 'notes.md', cwd: dir }])
      expect(await run(bin, ['bad'], dir)).toEqual({ code: EXIT.missing, stderr: 'xdg-open: no such file: bad\n' })
      expect((await run(bin, [], dir)).code).toBe(EXIT.syntax)
    } finally {
      server.close()
    }
  })

  it('says that WebDSH is not running when nothing serves the socket', async () => {
    const bin = await installCommand(dir)
    expect(await run(bin, ['x'], dir)).toEqual({ code: EXIT.unsupported, stderr: 'xdg-open: WebDSH is not running\n' })
  })
})

describe('the open message', () => {
  it('is recognised by its tag, version and an absolute path', () => {
    expect(isOpenMessage(openMessage('/root/a.yml'))).toBe(true)
    expect(isOpenMessage({ ...openMessage('/root/a.yml'), 'webdsh.editor': 2 })).toBe(false)
    expect(isOpenMessage(openMessage('relative'))).toBe(false)
    expect(isOpenMessage({ 'webdsh.credentials': 1, type: 'request' })).toBe(false)
  })
})
