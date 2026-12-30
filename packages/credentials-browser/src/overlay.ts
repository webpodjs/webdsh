/**
 * A credential store layered over the vault, for a page embedded in another site's: values that site provides stay in
 * the page's memory and are never stored. A reference the embedding site provides is asked for each time the Host
 * resolves it; a record it provides (a GitHub sign-in) is kept in memory, and the Host's writes to it stay there. Every
 * other reference and record is the vault's.
 * @module
 */

import { maskCredential, type Change, type Vault, type WriteOptions } from './vault.ts'
import type { ReferenceInfo, StoredRecord, VersionedRecord } from './protocol.ts'

/** What the bridge serves a Host from: the vault, or an overlay of it. */
export type CredentialStore = Pick<Vault, 'resolve' | 'describe' | 'set' | 'unset' | 'readRecord' | 'writeRecord' | 'listRecords' | 'onChange'>

/** A record of the overlay: its value (null: none, and none of the vault's either), and its version. */
interface OverlayRecord {
  record: StoredRecord | null
  version: number
  /** Whether the Host may write it (false: it stays as provided, and a write fails). */
  writable: boolean
}

/** Options of {@link CredentialOverlay}. */
export interface OverlayOptions {
  /** Who provides the values, for error messages (the embedding site's origin). */
  provider: string
  /** Asks the provider for a reference's value. */
  fetchReference?: (ref: string) => Promise<string | null>
  /** Called after the Host wrote or deleted a provided record. */
  onRecordWritten?: (key: string, record: StoredRecord | null) => void
}

/** Values another site provides, over the vault. */
export class CredentialOverlay implements CredentialStore {
  private readonly references = new Set<string>()
  private readonly records = new Map<string, OverlayRecord>()
  private readonly listeners = new Set<(change: Change) => void>()

  constructor(private readonly base: CredentialStore, private readonly options: OverlayOptions) {
    base.onChange((change) => {
      if (change.space === 'reference' ? this.references.has(change.name) : this.records.has(change.name)) return
      this.emit(change)
    })
  }

  /**
   * Have references provided: each resolve asks the provider, never the vault.
   * @param refs - reference names.
   */
  provideReferences(refs: Iterable<string>): void {
    for (const ref of refs) {
      this.references.add(ref)
      this.emit({ space: 'reference', name: ref })
    }
  }

  /**
   * Provide a record, or none (`null`: the Host reads none, and may not write one), or stop providing it
   * (`undefined`: the vault's again).
   * @param key - record key.
   * @param record - the record; null for none; undefined to give it back to the vault.
   * @param options - `writable`: whether the Host's writes are kept (in memory); default true for a record, false for none.
   */
  provideRecord(key: string, record: StoredRecord | null | undefined, options: { writable?: boolean } = {}): void {
    if (record === undefined) {
      if (!this.records.delete(key)) return
    } else {
      const version = (this.records.get(key)?.version ?? 0) + 1
      this.records.set(key, { record, version, writable: options.writable ?? record !== null })
    }
    this.emit({ space: 'record', name: key })
  }

  /** Whether a record is provided. */
  provides(key: string): boolean {
    return this.records.has(key)
  }

  onChange(listener: (change: Change) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(change: Change): void {
    for (const listener of [...this.listeners]) {
      try { listener(change) } catch (error) { console.error('credentials overlay: a change listener failed', error) }
    }
  }

  private refused(what: string): Error {
    return new Error(`${what} is provided by ${this.options.provider}`)
  }

  async resolve(ref: string): Promise<string | undefined> {
    if (!this.references.has(ref)) return this.base.resolve(ref)
    const value = await this.options.fetchReference?.(ref)
    return typeof value === 'string' && value.length > 0 ? value : undefined
  }

  async describe(ref: string): Promise<ReferenceInfo> {
    if (!this.references.has(ref)) return this.base.describe(ref)
    const value = await this.resolve(ref)
    return value === undefined ? { configured: false } : { configured: true, masked: maskCredential(value) }
  }

  async set(ref: string, value: string, options?: WriteOptions): Promise<void> {
    if (this.references.has(ref)) throw this.refused(ref)
    return this.base.set(ref, value, options)
  }

  async unset(ref: string, options?: WriteOptions): Promise<void> {
    if (this.references.has(ref)) throw this.refused(ref)
    return this.base.unset(ref, options)
  }

  async readRecord(key: string): Promise<VersionedRecord> {
    const provided = this.records.get(key)
    return provided === undefined ? this.base.readRecord(key) : { record: provided.record, version: provided.version }
  }

  async writeRecord(key: string, record: StoredRecord | null, expected: number, options: WriteOptions = {}): Promise<boolean> {
    const provided = this.records.get(key)
    if (provided === undefined) return this.base.writeRecord(key, record, expected, options)
    if (!provided.writable) throw this.refused(key)
    if (provided.version !== expected) return false
    provided.record = record
    provided.version++
    this.emit({ space: 'record', name: key, writer: options.writer })
    this.options.onRecordWritten?.(key, record)
    return true
  }

  async listRecords(): Promise<{ key: string; kind: StoredRecord['kind'] }[]> {
    const entries = (await this.base.listRecords()).filter(e => !this.records.has(e.key))
    for (const [key, { record }] of this.records) if (record !== null) entries.push({ key, kind: record.kind })
    return entries
  }
}
