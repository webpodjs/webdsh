import 'fake-indexeddb/auto'
import { execFileSync, fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { serveCredentials } from '../src/bridge.ts'
import { Vault } from '../src/vault.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

beforeAll(() => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url)), '-p', 'tsconfig.build.json'], { cwd: root })
}, 60_000)

describe('a Host process with an IPC channel', () => {
  it('reads and writes the page vault through process.send', async () => {
    const vault = await Vault.open({ database: 'fork-test' })
    await vault.set('DEEPSEEK_API_KEY', 'sk-stored-by-the-page')
    const child = fork(fileURLToPath(new URL('./fixtures/host-process.mjs', import.meta.url)), { cwd: root, stdio: 'inherit' })
    const stop = serveCredentials(vault, {
      send: (message) => { if (child.connected) child.send(message) },
      on: (_event, listener) => { child.on('message', listener); return () => { child.off('message', listener) } },
    })
    const result = await new Promise<unknown>((resolve, reject) => {
      child.on('message', (message: { test?: string }) => { if (message.test === 'result') resolve(message) })
      child.on('exit', code => { reject(new Error(`host process exited with ${code}`)) })
    })
    stop()
    expect(result).toEqual({ test: 'result', before: 'sk-stored-by-the-page', after: 'sk-set-by-the-host-process' })
    expect(await vault.resolve('DEEPSEEK_API_KEY')).toBe('sk-set-by-the-host-process')
    vault.close()
  }, 30_000)
})
