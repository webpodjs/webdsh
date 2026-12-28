/**
 * The page's credential vault: references and records stored in the app
 * origin's IndexedDB, each value encrypted with AES-GCM under a key that is
 * generated in the page and stored as a non-extractable `CryptoKey`. No value
 * is written anywhere a pod's processes can read (OPFS, the pod's file system,
 * process environments).
 *
 * Tabs of one origin share the vault; a change is announced to the other tabs
 * over a `BroadcastChannel` of the database's name.
 * @module
 */

import { RECORD_KEY_PATTERN, REFERENCE_PATTERN, type ReferenceInfo, type StoredRecord, type VersionedRecord } from './protocol.ts'

/** Default IndexedDB database name. */
export const DEFAULT_DATABASE = 'webdsh-credentials'

const DATABASE_VERSION = 1
const META = 'meta'
const REFERENCES = 'references'
const RECORDS = 'records'
const KEY_ID = 'aes-gcm'

/** One encrypted value as stored. */
interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

/** A stored record row; `sealed` is absent after a delete, so that versions never repeat. */
interface RecordRow {
  version: number
  sealed?: Sealed
  kind?: StoredRecord['kind']
}

/** Which stored value changed. */
export interface Change {
  space: 'reference' | 'record'
  name: string
  /** The `writer` the change was made with in this tab; undefined for another tab's change. */
  writer?: unknown
}

/** Options of one write. */
export interface WriteOptions {
  /** Identifies the writer to change listeners of this tab. */
  writer?: unknown
}

/** Options of {@link Vault.open}. */
export interface VaultOptions {
  /** IndexedDB database name and change channel name. */
  database?: string
  /** IndexedDB factory; `globalThis.indexedDB` by default. */
  indexedDB?: IDBFactory
  /** Web Crypto; `globalThis.crypto` by default. */
  crypto?: Crypto
}

function promised<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => { resolve(request.result) }
    request.onerror = () => { reject(request.error ?? new Error('IndexedDB request failed')) }
  })
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => { resolve() }
    transaction.onabort = () => { reject(transaction.error ?? new Error('IndexedDB transaction aborted')) }
    transaction.onerror = () => { reject(transaction.error ?? new Error('IndexedDB transaction failed')) }
  })
}

function checkReference(ref: string): void {
  if (!REFERENCE_PATTERN.test(ref)) throw new TypeError(`credential reference "${ref}" must match ${String(REFERENCE_PATTERN)}`)
}

function checkRecordKey(key: string): void {
  if (!RECORD_KEY_PATTERN.test(key)) throw new TypeError(`credential record key "${key}" must be "<scope>/<id>"`)
}

/**
 * A same-length preview that keeps the provider prefix (up to the first `-` or `_`), five leading and four trailing
 * characters only when at least eight stay hidden; otherwise every character is hidden.
 * @param value - the stored value.
 * @returns the preview.
 */
export function maskCredential(value: string): string {
  const chars = Array.from(value)
  const providerEnd = chars.findIndex(char => char === '-' || char === '_') + 1
  const hidden = chars.length - providerEnd - 5 - 4
  return hidden < 8 ? '•'.repeat(chars.length)
    : `${chars.slice(0, providerEnd + 5).join('')}${'•'.repeat(hidden)}${chars.slice(-4).join('')}`
}

/** The encrypted credential store of this origin. */
export class Vault {
  private readonly listeners = new Set<(change: Change) => void>()
  private readonly encoder = new TextEncoder()
  private readonly decoder = new TextDecoder()
  private closed = false

  private constructor(
    private readonly db: IDBDatabase,
    private readonly key: CryptoKey,
    private readonly crypto: Crypto,
    private readonly channel: BroadcastChannel | undefined,
  ) {
    channel?.addEventListener('message', (event: MessageEvent<unknown>) => {
      const data = event.data as Partial<Change> | null
      if (data === null || typeof data !== 'object' || typeof data.name !== 'string') return
      if (data.space !== 'reference' && data.space !== 'record') return
      this.emit({ space: data.space, name: data.name })
    })
  }

  /**
   * Open (and on first use create) the vault and its encryption key.
   * @param options - database name and platform objects.
   * @returns the open vault.
   */
  static async open(options: VaultOptions = {}): Promise<Vault> {
    const factory = options.indexedDB ?? globalThis.indexedDB
    const crypto = options.crypto ?? globalThis.crypto
    const database = options.database ?? DEFAULT_DATABASE
    const request = factory.open(database, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const store of [META, REFERENCES, RECORDS]) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store)
      }
    }
    const db = await promised(request)
    const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const transaction = db.transaction(META, 'readwrite')
    const store = transaction.objectStore(META)
    let key: CryptoKey = fresh
    const existing = await promised(store.get(KEY_ID) as IDBRequest<CryptoKey | undefined>)
    if (existing === undefined) {
      try {
        store.put(fresh, KEY_ID)
      } catch (error) {
        // (WebKit wraps a stored CryptoKey with a master key from the system's key store; without one, as in an
        // automated WebKit on macOS without a Keychain, it cannot be stored: a key for this page's life only)
        if (!(error instanceof DOMException && error.name === 'DataCloneError')) throw error
        console.warn('credentials vault: the encryption key cannot be stored here; values stored now last until the page is closed', error)
      }
    } else key = existing
    await completed(transaction)
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(database) : undefined
    return new Vault(db, key, crypto, channel)
  }

  /**
   * Listen to changes of stored values, in this tab and in the other tabs of the origin.
   * @param listener - called after each committed change.
   * @returns the function removing the listener.
   */
  onChange(listener: (change: Change) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Close the database and the change channel. */
  close(): void {
    this.closed = true
    this.channel?.close()
    this.db.close()
    this.listeners.clear()
  }

  private emit(change: Change): void {
    for (const listener of [...this.listeners]) {
      try { listener(change) } catch (error) { console.error('credentials vault: a change listener failed', error) }
    }
  }

  private committed(space: Change['space'], name: string, options: WriteOptions): void {
    this.channel?.postMessage({ space, name })
    this.emit({ space, name, writer: options.writer })
  }

  private async seal(aad: string, text: string): Promise<Sealed> {
    const iv = this.crypto.getRandomValues(new Uint8Array(12))
    const data = await this.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: this.encoder.encode(aad) }, this.key, this.encoder.encode(text))
    return { iv, data }
  }

  /** The value sealed under this vault's key; undefined for one sealed under a key not stored (a page's only). */
  private async open(aad: string, sealed: Sealed): Promise<string | undefined> {
    let plain: ArrayBuffer
    try {
      plain = await this.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: sealed.iv, additionalData: this.encoder.encode(aad) }, this.key, sealed.data)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'OperationError') return undefined
      throw error
    }
    return this.decoder.decode(plain)
  }

  private assertOpen(): void {
    if (this.closed) throw new Error('credentials vault is closed')
  }

  /**
   * The stored value of one reference.
   * @param ref - reference name, such as `DEEPSEEK_API_KEY`.
   * @returns the value, or undefined while none is stored.
   */
  async resolve(ref: string): Promise<string | undefined> {
    checkReference(ref)
    this.assertOpen()
    const sealed = await promised(this.db.transaction(REFERENCES).objectStore(REFERENCES).get(ref) as IDBRequest<Sealed | undefined>)
    return sealed === undefined ? undefined : this.open(`${REFERENCES}:${ref}`, sealed)
  }

  /**
   * Whether a reference has a value, with a masked preview.
   * @param ref - reference name.
   * @returns configured state and preview.
   */
  async describe(ref: string): Promise<ReferenceInfo> {
    const value = await this.resolve(ref)
    return value === undefined ? { configured: false } : { configured: true, masked: maskCredential(value) }
  }

  /**
   * Store the value of one reference.
   * @param ref - reference name.
   * @param value - non-empty value.
   * @param options - writer identity for change listeners.
   */
  async set(ref: string, value: string, options: WriteOptions = {}): Promise<void> {
    checkReference(ref)
    if (value.length === 0) throw new TypeError(`an empty value cannot be stored for "${ref}"; unset it instead`)
    this.assertOpen()
    const sealed = await this.seal(`${REFERENCES}:${ref}`, value)
    const transaction = this.db.transaction(REFERENCES, 'readwrite')
    transaction.objectStore(REFERENCES).put(sealed, ref)
    await completed(transaction)
    this.committed('reference', ref, options)
  }

  /**
   * Remove the value of one reference; removing an absent one is a no-op.
   * @param ref - reference name.
   * @param options - writer identity for change listeners.
   */
  async unset(ref: string, options: WriteOptions = {}): Promise<void> {
    checkReference(ref)
    this.assertOpen()
    const transaction = this.db.transaction(REFERENCES, 'readwrite')
    const store = transaction.objectStore(REFERENCES)
    const existed = (await promised(store.count(ref))) > 0
    if (existed) store.delete(ref)
    await completed(transaction)
    if (existed) this.committed('reference', ref, options)
  }

  /**
   * One stored record with its version.
   * @param key - record key `<scope>/<id>`.
   * @returns the record (null while none is stored) and the version a conditional write names.
   */
  async readRecord(key: string): Promise<VersionedRecord> {
    checkRecordKey(key)
    this.assertOpen()
    const row = await promised(this.db.transaction(RECORDS).objectStore(RECORDS).get(key) as IDBRequest<RecordRow | undefined>)
    const text = row?.sealed === undefined ? undefined : await this.open(`${RECORDS}:${key}`, row.sealed)
    return { record: text === undefined ? null : JSON.parse(text) as StoredRecord, version: row?.version ?? 0 }
  }

  /**
   * Write or delete a record when its stored version still equals `expected`.
   * @param key - record key.
   * @param record - the new record, or null to delete it.
   * @param expected - the version the caller read.
   * @param options - writer identity for change listeners.
   * @returns false, writing nothing, when another writer changed the record since.
   */
  async writeRecord(key: string, record: StoredRecord | null, expected: number, options: WriteOptions = {}): Promise<boolean> {
    checkRecordKey(key)
    this.assertOpen()
    const sealed = record === null ? undefined : await this.seal(`${RECORDS}:${key}`, JSON.stringify(record))
    const transaction = this.db.transaction(RECORDS, 'readwrite')
    const store = transaction.objectStore(RECORDS)
    const row = await promised(store.get(key) as IDBRequest<RecordRow | undefined>)
    const version = row?.version ?? 0
    if (version !== expected) {
      await completed(transaction)
      return false
    }
    if (record === null && row?.sealed === undefined) {
      await completed(transaction)
      return true
    }
    const next: RecordRow = sealed === undefined || record === null ? { version: version + 1 } : { version: version + 1, sealed, kind: record.kind }
    store.put(next, key)
    await completed(transaction)
    this.committed('record', key, options)
    return true
  }

  /**
   * Every stored record's key and kind; never values.
   * @returns the stored records.
   */
  async listRecords(): Promise<{ key: string; kind: StoredRecord['kind'] }[]> {
    this.assertOpen()
    const transaction = this.db.transaction(RECORDS)
    const store = transaction.objectStore(RECORDS)
    const [keys, rows] = await Promise.all([
      promised(store.getAllKeys()),
      promised(store.getAll() as IDBRequest<RecordRow[]>),
    ])
    const entries: { key: string; kind: StoredRecord['kind'] }[] = []
    rows.forEach((row, index) => {
      const key = keys[index]
      if (row.sealed !== undefined && row.kind !== undefined && typeof key === 'string') entries.push({ key, kind: row.kind })
    })
    return entries
  }
}
