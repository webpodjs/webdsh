/**
 * A ZIP archive written as a stream: each entry's data is read, deflated (the browser's CompressionStream) and written
 * as it arrives, its sizes and CRC in a data descriptor after it, so no file is held whole. ZIP64 records are written
 * for a file of 4 GiB or more, for entries past 4 GiB into the archive, and past 65535 entries.
 */
import { crc32 } from './crc32.ts'

/** One entry of an archive. */
export interface ZipEntry {
  /** Path in the archive, `/`-separated, relative; a directory's ends with `/`. */
  readonly name: string
  /** Milliseconds since the epoch. */
  readonly mtime: number
  /** Permission bits (`0o755`), kept as the entry's Unix mode. */
  readonly mode: number
  /** A file's size as listed, which decides whether its sizes take ZIP64 fields. */
  readonly size?: number
  /** A file's data; absent for a directory. */
  readonly open?: () => ReadableStream<Uint8Array>
}

const MAX16 = 0xFFFF
const MAX32 = 0xFFFFFFFF
/** A file this large or larger has ZIP64 sizes: its deflated size can exceed its size by a little. */
const ZIP64_SIZE = 0xFFFF0000
const encoder = new TextEncoder()

class Bytes {
  readonly bytes: Uint8Array
  private readonly view: DataView
  private at = 0
  constructor(length: number) {
    this.bytes = new Uint8Array(length)
    this.view = new DataView(this.bytes.buffer)
  }

  u16(value: number): this { this.view.setUint16(this.at, value, true); this.at += 2; return this }
  u32(value: number): this { this.view.setUint32(this.at, value >>> 0, true); this.at += 4; return this }
  u64(value: number): this { this.view.setBigUint64(this.at, BigInt(value), true); this.at += 8; return this }
  raw(value: Uint8Array): this { this.bytes.set(value, this.at); this.at += value.length; return this }
}

/** MS-DOS time and date of a moment, in the local time zone (as unzip shows them); 1980 at the earliest. */
function dosDateTime(mtime: number): [time: number, date: number] {
  const d = new Date(Number.isFinite(mtime) ? mtime : 0)
  if (d.getFullYear() < 1980) return [0, (1 << 5) | 1]
  return [
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  ]
}

interface Written {
  readonly name: Uint8Array
  readonly directory: boolean
  readonly zip64: boolean
  readonly time: number
  readonly date: number
  readonly mode: number
  readonly offset: number
  readonly crc: number
  readonly compressed: number
  readonly size: number
}

// General purpose flags: bit 11, UTF-8 names; bit 3 (a file's), its sizes and CRC in a data descriptor after its data.
const UTF8 = 0x0800
const FLAGS = UTF8 | 0x0008

function localHeader(name: Uint8Array, directory: boolean, zip64: boolean, time: number, date: number): Uint8Array {
  const header = new Bytes(30 + name.length + (zip64 ? 20 : 0))
  header.u32(0x04034b50).u16(zip64 ? 45 : 20).u16(directory ? UTF8 : FLAGS).u16(directory ? 0 : 8).u16(time).u16(date)
    .u32(0).u32(zip64 ? MAX32 : 0).u32(zip64 ? MAX32 : 0).u16(name.length).u16(zip64 ? 20 : 0).raw(name)
  if (zip64) header.u16(0x0001).u16(16).u64(0).u64(0)
  return header.bytes
}

function descriptor(entry: Written): Uint8Array {
  const out = new Bytes(entry.zip64 ? 24 : 16).u32(0x08074b50).u32(entry.crc)
  if (entry.zip64) out.u64(entry.compressed).u64(entry.size)
  else out.u32(entry.compressed).u32(entry.size)
  return out.bytes
}

function centralHeader(entry: Written): Uint8Array {
  const { name, zip64 } = entry
  const header = new Bytes(46 + name.length + (zip64 ? 28 : 0))
  const type = entry.directory ? 0o040000 : 0o100000
  // Made by Unix (3), so readers take the mode from the external attributes; MS-DOS's directory bit as well.
  header.u32(0x02014b50).u16((3 << 8) | 45).u16(zip64 ? 45 : 20).u16(entry.directory ? UTF8 : FLAGS).u16(entry.directory ? 0 : 8)
    .u16(entry.time).u16(entry.date).u32(entry.crc)
    .u32(zip64 ? MAX32 : entry.compressed).u32(zip64 ? MAX32 : entry.size)
    .u16(name.length).u16(zip64 ? 28 : 0).u16(0).u16(0).u16(0)
    .u32((((type | (entry.mode & 0o7777)) << 16) | (entry.directory ? 0x10 : 0)) >>> 0)
    .u32(zip64 ? MAX32 : entry.offset).raw(name)
  if (zip64) header.u16(0x0001).u16(24).u64(entry.size).u64(entry.compressed).u64(entry.offset)
  return header.bytes
}

function end(count: number, start: number, size: number): Uint8Array[] {
  const zip64 = count > MAX16 || start >= MAX32 || size >= MAX32
  const records: Uint8Array[] = []
  if (zip64) {
    records.push(new Bytes(56).u32(0x06064b50).u64(44).u16((3 << 8) | 45).u16(45).u32(0).u32(0)
      .u64(count).u64(count).u64(size).u64(start).bytes)
    records.push(new Bytes(20).u32(0x07064b50).u32(0).u64(start + size).u32(1).bytes)
  }
  records.push(new Bytes(22).u32(0x06054b50).u16(0).u16(0).u16(Math.min(count, MAX16)).u16(Math.min(count, MAX16))
    .u32(Math.min(size, MAX32)).u32(Math.min(start, MAX32)).u16(0).bytes)
  return records
}

async function* chunks(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const central: Uint8Array[] = []
  let offset = 0
  for await (const entry of entries) {
    const name = encoder.encode(entry.name)
    const directory = entry.open === undefined
    const zip64 = (!directory && (entry.size ?? 0) >= ZIP64_SIZE) || offset >= MAX32
    const [time, date] = dosDateTime(entry.mtime)
    const header = localHeader(name, directory, zip64, time, date)
    const start = offset
    yield header
    offset += header.length
    let crc = 0
    let size = 0
    let compressed = 0
    if (entry.open !== undefined) {
      const counted = entry.open().pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) { crc = crc32(crc, chunk); size += chunk.length; controller.enqueue(chunk) },
      }))
      const reader = counted.pipeThrough(new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>).getReader()
      let done = false
      try {
        for (;;) {
          const next = await reader.read()
          if (next.done) { done = true; break }
          compressed += next.value.length
          yield next.value
        }
      } finally {
        if (!done) await reader.cancel().catch((_cancelled: unknown) => {})
      }
      if (!zip64 && (size >= MAX32 || compressed >= MAX32)) throw new Error(`${entry.name} grew past 4 GiB while it was archived`)
    }
    const written: Written = { name, directory, zip64, time, date, mode: entry.mode, offset: start, crc, compressed, size }
    if (!directory) {
      const tail = descriptor(written)
      yield tail
      offset += compressed + tail.length
    }
    central.push(centralHeader(written))
  }
  let size = 0
  for (const record of central) { yield record; size += record.length }
  yield* end(central.length, offset, size)
}

/**
 * @param entries - the archive's entries, in order; read one at a time, as the archive is.
 * @returns the archive's bytes; cancelling it stops reading the entries.
 */
export function zipStream(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array> {
  const it = chunks(entries)
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await it.next()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
    async cancel() { await it.return(undefined) },
  }, { highWaterMark: 0 })
}
