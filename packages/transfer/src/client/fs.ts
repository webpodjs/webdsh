/** What this package uses of the pod's files (`pod.fs`). */

/** A directory entry; `type` is the pod's: `file`, `dir`, `symlink`, ... */
export interface TransferDirEntry {
  readonly name: string
  readonly type: string
}

/** An entry's metadata, without following a final link. */
export interface TransferStat {
  readonly type: string
  readonly size: number
  readonly mode: number
  /** Milliseconds since the epoch. */
  readonly mtime: number
}

/** The part of `pod.fs` that uploads, downloads, imports and exports use. */
export interface TransferFs {
  readdir(path: string): Promise<TransferDirEntry[]>
  lstat(path: string): Promise<TransferStat>
  /** Streams a file, reading the next chunk only as the stream is read. */
  createReadStream(path: string): ReadableStream<Uint8Array>
  /** Creates or truncates; a stream is written as it arrives. */
  writeFile(path: string, data: ReadableStream<Uint8Array> | Uint8Array, options?: { mode?: number; durable?: boolean }): Promise<void>
  mkdir(path: string, options?: { recursive?: boolean }): Promise<void>
  /** Everything written so far on storage (after writes with `durable: false`). */
  sync?(): Promise<void>
}

/**
 * @param fs - the pod's files.
 * @param path - absolute path.
 * @returns whether something is at the path.
 */
export function exists(fs: TransferFs, path: string): Promise<boolean> {
  return fs.lstat(path).then(() => true, (_missing: unknown) => false)
}
