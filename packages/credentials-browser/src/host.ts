/**
 * Host half of the browser credentials store: a DSH credentials provider
 * (`ctx.credentials`) whose values live in the page's vault, never in the
 * Host's file system or environment. Each operation asks the page over the
 * Host process's IPC channel, so a value is held in Host memory only for the
 * operation that resolved it.
 *
 * The Host must be started with an IPC channel to the page (a WebPod
 * `pod.spawn(..., { ipc: true })`, or a Node `fork()` in tests); without
 * one the provider fails at load.
 * @module
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CredentialProvider, isCredentialKeySegment, isCredentialRefName, parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import type {
  CredentialInfo, CredentialKey, CredentialRecord, CredentialRecordEntry, CredentialRecordInfo, CredentialRef,
  ResolvedCredential,
} from '@deepseek-ai/dsh-credentials'
import {
  CHANNEL, isMessage, PROTOCOL_VERSION, type Message, type OperationName, type Operations, type StoredRecord,
} from './protocol.ts'

/** Source layer id this provider reports for every stored value. */
export const SOURCE = 'browser'

/** Plugin config. */
export interface Config {
  /** Milliseconds one request waits for the page's answer before it fails. */
  requestTimeoutMs: number
  /** Conditional record writes tried before a modify fails because other writers keep changing the record. */
  maxWriteAttempts: number
}

/** The IPC channel the provider talks over; `process` in a Host started with one. */
export interface Channel {
  send(message: Message): void
  on(listener: (message: unknown) => void): () => void
}

/**
 * The Host process's own IPC channel.
 * @returns the channel, or undefined when the process was started without one.
 */
export function processChannel(): Channel | undefined {
  if (typeof process.send !== 'function') return undefined
  return {
    send: (message) => { process.send!(message) },
    on: (listener) => {
      process.on('message', listener)
      return () => { process.off('message', listener) }
    },
  }
}

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

/** Credentials provider backed by the page's vault. */
export class BrowserCredentialProvider extends CredentialProvider {
  static Config: z<Config> = z.object({
    requestTimeoutMs: z.number().min(1).default(10_000),
    maxWriteAttempts: z.number().step(1).min(1).default(8),
  })

  private readonly channel: Channel
  private readonly pending = new Map<number, Pending>()
  private nextId = 1
  /** Record modifications of this Host, serialized per key; other writers are excluded by the vault's version check. */
  private readonly recordChains = new Map<string, Promise<unknown>>()
  private closed = false

  /**
   * @param ctx - plugin context.
   * @param config - validated config.
   * @param channel - IPC channel to the page; the process's own by default.
   * @throws Error when the process has no IPC channel.
   */
  constructor(ctx: Context, public config: Config, channel: Channel | undefined = processChannel()) {
    super(ctx)
    if (channel === undefined) {
      throw new Error('credentials-browser: this Host process has no IPC channel to the page; start it with one')
    }
    this.channel = channel
  }

  async* [Service.init](): AsyncGenerator<() => Promise<void> | void, void, void> {
    const off = this.channel.on(message => { this.receive(message) })
    yield () => {
      this.closed = true
      off()
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timer)
        pending.reject(new Error('credentials-browser: the provider was disposed before the page answered'))
        this.pending.delete(id)
      }
    }
  }

  private receive(message: unknown): void {
    if (!isMessage(message)) return
    switch (message.type) {
      case 'response': {
        const pending = this.pending.get(message.id)
        if (pending === undefined) return
        this.pending.delete(message.id)
        clearTimeout(pending.timer)
        if (message.ok) pending.resolve(message.result)
        else pending.reject(new Error(`credentials-browser: the page vault failed: ${message.error}`))
        return
      }
      case 'changed':
        if (message.space === 'reference' && isCredentialRefName(message.name)) {
          this.notifyUpdated(message.name as CredentialRef)
        } else if (message.space === 'record' && isRecordKey(message.name)) {
          this.notifyRecordUpdated(parseCredentialKey(message.name))
        }
        return
      case 'request':
        // Requests go from the Host to the page only.
        return
      default:
        // Messages of a later protocol revision are not addressed to this provider.
        return
    }
  }

  private request<Op extends OperationName>(op: Op, ...args: Operations[Op]['args']): Promise<Operations[Op]['result']> {
    if (this.closed) return Promise.reject(new Error(`credentials-browser: disposed; cannot ${op}`))
    const id = this.nextId++
    return new Promise<Operations[Op]['result']>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`credentials-browser: the page did not answer ${op} within ${this.config.requestTimeoutMs} ms`))
      }, this.config.requestTimeoutMs)
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
      try {
        this.channel.send({ [CHANNEL]: PROTOCOL_VERSION, type: 'request', id, op, args })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`credentials-browser: cannot reach the page: ${String(error)}`, { cause: error }))
      }
    })
  }

  override async resolve(ref: CredentialRef): Promise<ResolvedCredential | undefined> {
    const value = await this.request('resolve', ref)
    return value === null || value.length === 0 ? undefined : { value, source: SOURCE }
  }

  override async describe(ref: CredentialRef): Promise<CredentialInfo> {
    const info = await this.request('describe', ref)
    return info.configured
      ? { configured: true, source: SOURCE, writable: true, ...info.masked === undefined ? {} : { masked: info.masked } }
      : { configured: false, writable: true }
  }

  override async set(ref: CredentialRef, value: string): Promise<void> {
    if (value.length === 0) {
      throw new Error(`credentials-browser: an empty value cannot be stored for "${ref}"; use unset`)
    }
    await this.request('set', ref, value)
    this.notifyUpdated(ref)
  }

  override async unset(ref: CredentialRef): Promise<void> {
    await this.request('unset', ref)
    this.notifyUpdated(ref)
  }

  override async readRecord(key: CredentialKey): Promise<CredentialRecord | undefined> {
    return (await this.request('readRecord', key)).record ?? undefined
  }

  override async describeRecord(key: CredentialKey): Promise<CredentialRecordInfo> {
    const { record } = await this.request('readRecord', key)
    return record === null ? { configured: false, writable: true } : { configured: true, kind: record.kind, writable: true }
  }

  override async listRecords(): Promise<readonly CredentialRecordEntry[]> {
    const entries = await this.request('listRecords')
    return entries.filter(entry => isRecordKey(entry.key)).map(entry => ({ key: parseCredentialKey(entry.key), kind: entry.kind }))
  }

  override modifyRecord(
    key: CredentialKey,
    mutate: (current: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>,
  ): Promise<CredentialRecord | undefined> {
    return this.serialize(key, async () => {
      for (let attempt = 0; attempt < this.config.maxWriteAttempts; attempt++) {
        const { record, version } = await this.request('readRecord', key)
        const current = record ?? undefined
        const next = await mutate(current)
        if (next === undefined) return current
        assertStorable(key, next)
        if (await this.request('writeRecord', key, next, version)) {
          this.notifyRecordUpdated(key)
          return next
        }
      }
      throw new Error(`credentials-browser: record "${key}" kept changing during ${this.config.maxWriteAttempts} write attempts`)
    })
  }

  override deleteRecord(key: CredentialKey): Promise<void> {
    return this.serialize(key, async () => {
      for (let attempt = 0; attempt < this.config.maxWriteAttempts; attempt++) {
        const { record, version } = await this.request('readRecord', key)
        if (record === null) return
        if (await this.request('writeRecord', key, null, version)) {
          this.notifyRecordUpdated(key)
          return
        }
      }
      throw new Error(`credentials-browser: record "${key}" kept changing during ${this.config.maxWriteAttempts} delete attempts`)
    })
  }

  private serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.recordChains.get(key) ?? Promise.resolve()
    const result = previous.then(operation, operation)
    const settled = result.then(() => {}, () => {})
    this.recordChains.set(key, settled)
    void settled.then(() => { if (this.recordChains.get(key) === settled) this.recordChains.delete(key) })
    return result
  }
}

function isRecordKey(value: string): boolean {
  const [scope, id, ...rest] = value.split('/')
  return rest.length === 0 && scope !== undefined && id !== undefined && isCredentialKeySegment(scope) && isCredentialKeySegment(id)
}

/** Refuse a record the vault could not store as JSON. */
function assertStorable(key: string, record: StoredRecord): void {
  if (record.kind === 'grant') {
    let text: string | undefined
    try { text = JSON.stringify(record.payload) } catch (error) {
      throw new Error(`credentials-browser: record "${key}" payload is not JSON: ${String(error)}`, { cause: error })
    }
    if (text === undefined) throw new Error(`credentials-browser: record "${key}" payload is not JSON`)
    return
  }
  if (record.key !== undefined && record.key.length === 0) {
    throw new Error(`credentials-browser: record "${key}" carries an empty key; omit it instead`)
  }
}

export default BrowserCredentialProvider
