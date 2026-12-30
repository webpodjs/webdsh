/**
 * Host plugin of the editor: an `xdg-open` for the pod (./opener.ts) whose files open in the page's editor. The Host
 * puts the command first on its PATH, so DeepSeek Harness's own opening of a file in a text editor (Settings, "Open
 * settings file") and the agent's commands find it; each file it is asked for goes to the page over the Host
 * process's IPC channel, where the Client half opens it in the right Sidebar.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import { openMessage } from '../shared.ts'
import { EXIT, installCommand, resolveTarget, serveOpener, SOCKET_FILE, withFirst } from './opener.ts'

export * from './opener.ts'
export * from '../shared.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-editor'

/** Plugin config. */
export interface Config {
  /** Where the command and its socket go; empty: ~/.webdsh. */
  readonly directory?: string
}

/** Installs the command and serves it. */
export function apply(ctx: Context, config: Config = {}): void {
  const logger = ctx.logger(name)
  const send = typeof process.send === 'function' ? process.send.bind(process) : undefined
  if (send === undefined) {
    // (a Host started without the page: nothing would show the file)
    logger.warn('no IPC channel to the page: xdg-open is not set up')
    return
  }
  const dir = config.directory || join(homedir(), '.webdsh')
  let server: Server | undefined
  let stopped = false
  ctx.effect(() => () => {
    stopped = true
    server?.close()
  }, 'webdsh-editor: xdg-open')
  void (async () => {
    const bin = await installCommand(dir)
    const listening = await serveOpener(join(dir, SOCKET_FILE), async ({ target, cwd }) => {
      const resolved = await resolveTarget(target, cwd)
      if (!('path' in resolved)) return resolved
      try {
        send(openMessage(resolved.path))
      } catch {
        return { code: EXIT.failed, error: 'the page is not connected' }
      }
      return {}
    })
    if (stopped) {
      listening.close()
      return
    }
    server = listening
    process.env.PATH = withFirst(process.env.PATH, bin)
  })().catch((error: unknown) => { logger.warn('xdg-open is not set up: ' + String(error)) })
}
