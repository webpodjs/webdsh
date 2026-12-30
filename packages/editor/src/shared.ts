/**
 * What the Host half tells the page, and the page the Client half: a file of the pod to open in the editor.
 *
 * The Host half sends an {@link OpenMessage} over the Host process's IPC channel to the page (the channel the page's
 * credentials vault answers on too: each side ignores messages without its tag). The page dispatches it on `window` as
 * an {@link OPEN_EVENT}, which the Client half, loaded into the same page, listens for.
 */

/** The tag every editor message carries; its value is {@link PROTOCOL_VERSION}. */
export const CHANNEL = 'webdsh.editor'

/** Version of this message set; a side drops messages of another version. */
export const PROTOCOL_VERSION = 1

/** Host to page: open this file. */
export interface OpenMessage {
  readonly [CHANNEL]: typeof PROTOCOL_VERSION
  readonly type: 'open'
  /** Absolute path in the pod. */
  readonly path: string
}

/**
 * @param path - absolute path in the pod.
 * @returns the message that asks the page to open it.
 */
export function openMessage(path: string): OpenMessage {
  return { [CHANNEL]: PROTOCOL_VERSION, type: 'open', path }
}

/** Whether a message of the IPC channel is an {@link OpenMessage}. */
export function isOpenMessage(message: unknown): message is OpenMessage {
  if (typeof message !== 'object' || message === null) return false
  const m = message as Partial<Record<string, unknown>>
  return m[CHANNEL] === PROTOCOL_VERSION && m.type === 'open' && typeof m.path === 'string' && m.path.startsWith('/')
}

/** The event the page dispatches on `window` for each {@link OpenMessage}; its `detail` is {@link OpenEventDetail}. */
export const OPEN_EVENT = 'webdsh-editor:open'

/** The {@link OPEN_EVENT}'s detail. */
export interface OpenEventDetail {
  readonly path: string
}
