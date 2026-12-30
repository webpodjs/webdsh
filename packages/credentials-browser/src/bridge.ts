/**
 * Page half of the browser credentials store: answers the Host provider's
 * requests from the vault, and tells the Host about changes made outside it.
 * @module
 */

import { CHANNEL, isMessage, PROTOCOL_VERSION, type Message, type Operations, type RequestMessage } from './protocol.ts'
import type { CredentialStore } from './overlay.ts'

/** The page's end of one Host process's IPC channel. */
export interface HostChannel {
  send(message: Message): void
  /** @returns the function removing the listener. */
  on(event: 'message', listener: (message: unknown) => void): () => void
}

type Handlers = { [Op in keyof Operations]: (...args: Operations[Op]['args']) => Promise<Operations[Op]['result']> }

/**
 * Serve one Host process's credential requests until the returned function is called or the process ends.
 * @param vault - the open vault, or an overlay of it.
 * @param channel - the Host process's IPC channel.
 * @returns the function that stops serving.
 */
export function serveCredentials(vault: CredentialStore, channel: HostChannel): () => void {
  const writer = {}
  const handlers: Handlers = {
    resolve: async ref => (await vault.resolve(ref)) ?? null,
    describe: ref => vault.describe(ref),
    set: async (ref, value) => { await vault.set(ref, value, { writer }); return null },
    unset: async (ref) => { await vault.unset(ref, { writer }); return null },
    readRecord: key => vault.readRecord(key),
    writeRecord: (key, record, expected) => vault.writeRecord(key, record, expected, { writer }),
    listRecords: () => vault.listRecords(),
  }
  const answer = async (request: RequestMessage): Promise<void> => {
    const handler = Object.hasOwn(handlers, request.op) ? handlers[request.op] as (...args: unknown[]) => Promise<unknown> : undefined
    let message: Message
    try {
      if (handler === undefined) throw new Error(`unknown operation "${String(request.op)}"`)
      if (!Array.isArray(request.args)) throw new TypeError('arguments must be an array')
      message = { [CHANNEL]: PROTOCOL_VERSION, type: 'response', id: request.id, ok: true, result: await handler(...request.args) }
    } catch (error) {
      message = { [CHANNEL]: PROTOCOL_VERSION, type: 'response', id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    send(message)
  }
  let stopped = false
  const send = (message: Message): void => {
    if (stopped) return
    // A Host process that has ended takes its channel with it; nothing is left to answer.
    try { channel.send(message) } catch (error) { console.warn('credentials bridge: the Host channel is closed', error) }
  }
  const offMessage = channel.on('message', (message) => {
    if (isMessage(message) && message.type === 'request' && typeof message.id === 'number') void answer(message)
  })
  const offChange = vault.onChange((change) => {
    if (stopped || change.writer === writer) return
    send({ [CHANNEL]: PROTOCOL_VERSION, type: 'changed', space: change.space, name: change.name })
  })
  return () => {
    stopped = true
    offMessage()
    offChange()
  }
}
