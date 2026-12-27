/**
 * Messages between the Host credentials provider and the page vault, carried
 * over the Host process's IPC channel (`process.send` / `process.on('message')`
 * in the Host, the spawned process's IPC channel in the page).
 *
 * Every message carries the {@link CHANNEL} tag so that other users of the same
 * IPC channel can share it: each side ignores messages without the tag.
 * Absence is `null` on the wire, never `undefined`, because the channel may
 * serialize messages as JSON.
 * @module
 */

/** Tag property every credentials message carries; its value is {@link PROTOCOL_VERSION}. */
export const CHANNEL = 'webdsh.credentials'

/** Version of this message set; a side drops messages of another version. */
export const PROTOCOL_VERSION = 1

/** A stored credential record, as the DSH credential seam defines it. */
export type StoredRecord =
  | { readonly kind: 'api-key'; readonly key?: string; readonly env?: Readonly<Record<string, string>> }
  | { readonly kind: 'grant'; readonly payload: unknown }

/** What the vault says about one reference; never the full value. */
export interface ReferenceInfo {
  configured: boolean
  /** Masked preview of the stored value. */
  masked?: string
}

/** One stored record and the version a conditional write must name. */
export interface VersionedRecord {
  record: StoredRecord | null
  /** 0 while no record is stored; increases with each write. */
  version: number
}

/** Operations the Host asks the vault for, with their arguments and results. */
export interface Operations {
  resolve: { args: [ref: string]; result: string | null }
  describe: { args: [ref: string]; result: ReferenceInfo }
  set: { args: [ref: string, value: string]; result: null }
  unset: { args: [ref: string]; result: null }
  readRecord: { args: [key: string]; result: VersionedRecord }
  /** Write when the stored version still equals `expected`; the result is false when it does not. */
  writeRecord: { args: [key: string, record: StoredRecord | null, expected: number]; result: boolean }
  listRecords: { args: []; result: { key: string; kind: StoredRecord['kind'] }[] }
}

/** Name of one operation. */
export type OperationName = keyof Operations

/** Host to page: one operation. */
export interface RequestMessage<Op extends OperationName = OperationName> {
  [CHANNEL]: typeof PROTOCOL_VERSION
  type: 'request'
  id: number
  op: Op
  args: Operations[Op]['args']
}

/** Page to Host: the outcome of one request. */
export type ResponseMessage =
  | { [CHANNEL]: typeof PROTOCOL_VERSION; type: 'response'; id: number; ok: true; result: unknown }
  | { [CHANNEL]: typeof PROTOCOL_VERSION; type: 'response'; id: number; ok: false; error: string }

/** Page to Host: a stored value changed outside this Host (another tab, the page's own sign-in). */
export interface ChangeMessage {
  [CHANNEL]: typeof PROTOCOL_VERSION
  type: 'changed'
  space: 'reference' | 'record'
  name: string
}

/** Any credentials message. */
export type Message = RequestMessage | ResponseMessage | ChangeMessage

/**
 * Whether a value received on the IPC channel is a credentials message of this version.
 * @param value - a received message.
 * @returns true for a tagged message with a known type.
 */
export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false
  const tagged = value as Record<string, unknown>
  return tagged[CHANNEL] === PROTOCOL_VERSION
    && (tagged.type === 'request' || tagged.type === 'response' || tagged.type === 'changed')
}

/** Grammar of a reference name: a POSIX shell identifier. */
export const REFERENCE_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Grammar of a record key: `<scope>/<id>`, each a lowercase hyphenated identifier. */
export const RECORD_KEY_PATTERN = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/
