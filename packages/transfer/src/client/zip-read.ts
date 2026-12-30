/**
 * Reading a ZIP archive from a Blob (a picked file): its central directory first, then each entry's data as a stream
 * of its own slice of the Blob, inflated by the browser's DecompressionStream, so no entry is held whole. ZIP64
 * archives are read too. Encrypted entries and methods other than stored and deflated are left out.
 */
import { crc32 } from './crc32.ts'

/** What the central directory says of an entry. */
export interface ZipFileEntry {
  /** As stored: `/`-separated (`\\` from some Windows tools), a directory's ending with `/`. */
  readonly name: string
  readonly kind: 'file' | 'dir' | 'symlink'
  /** Unix permission bits, 0 where the archive has none. */
  readonly mode: number
  readonly method: number
  readonly encrypted: boolean
  readonly crc: number
  readonly compressedSize: number
  readonly size: number
  /** Offset of the entry's local header. */
  readonly offset: number
}

const MAX16 = 0xFFFF
const MAX32 = 0xFFFFFFFF
const utf8 = new TextDecoder()

async function view(blob: Blob, start: number, length: number): Promise<DataView> {
  const bytes = await blob.slice(start, start + length).arrayBuffer()
  if (bytes.byteLength < length) throw new Error('the ZIP file is cut short')
  return new DataView(bytes)
}

const u64 = (v: DataView, at: number): number => Number(v.getBigUint64(at, true))

/**
 * @param blob - the archive.
 * @returns its entries, in the central directory's order.
 */
export async function zipEntries(blob: Blob): Promise<ZipFileEntry[]> {
  // The end of central directory record: 22 bytes, after it a comment of up to 65535.
  const tailLength = Math.min(blob.size, 22 + MAX16)
  const tailStart = blob.size - tailLength
  const tail = await view(blob, tailStart, tailLength)
  let eocd = -1
  for (let at = tailLength - 22; at >= 0; at--) {
    if (tail.getUint32(at, true) === 0x06054b50) { eocd = at; break }
  }
  if (eocd < 0) throw new Error('not a ZIP file')
  let count = tail.getUint16(eocd + 10, true)
  let size = tail.getUint32(eocd + 12, true)
  let start = tail.getUint32(eocd + 16, true)
  if (count === MAX16 || size === MAX32 || start === MAX32) {
    const locator = eocd - 20
    if (locator < 0 || tail.getUint32(locator, true) !== 0x07064b50) throw new Error('a ZIP64 file without its locator')
    const record = await view(blob, u64(tail, locator + 8), 56)
    if (record.getUint32(0, true) !== 0x06064b50) throw new Error('a ZIP64 file without its end record')
    count = u64(record, 32)
    size = u64(record, 40)
    start = u64(record, 48)
  }
  const cd = await view(blob, start, size)
  const entries: ZipFileEntry[] = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(at, true) !== 0x02014b50) throw new Error('a damaged ZIP central directory')
    const madeBy = cd.getUint16(at + 4, true) >> 8
    const flags = cd.getUint16(at + 8, true)
    const method = cd.getUint16(at + 10, true)
    const crc = cd.getUint32(at + 16, true)
    let compressedSize = cd.getUint32(at + 20, true)
    let fileSize = cd.getUint32(at + 24, true)
    const nameLength = cd.getUint16(at + 28, true)
    const extraLength = cd.getUint16(at + 30, true)
    const commentLength = cd.getUint16(at + 32, true)
    const external = cd.getUint32(at + 38, true)
    let offset = cd.getUint32(at + 42, true)
    const name = utf8.decode(new Uint8Array(cd.buffer, at + 46, nameLength))
    // ZIP64 extended information: the fields whose 32-bit value is all ones, in this order.
    for (let e = at + 46 + nameLength, extraEnd = e + extraLength; e + 4 <= extraEnd;) {
      const id = cd.getUint16(e, true)
      const length = cd.getUint16(e + 2, true)
      if (id === 0x0001) {
        let f = e + 4
        if (fileSize === MAX32) { fileSize = u64(cd, f); f += 8 }
        if (compressedSize === MAX32) { compressedSize = u64(cd, f); f += 8 }
        if (offset === MAX32) { offset = u64(cd, f) }
      }
      e += 4 + length
    }
    const unix = madeBy === 3 ? external >>> 16 : 0
    const type = unix & 0o170000
    const kind = type === 0o120000 ? 'symlink'
      : type === 0o040000 || name.endsWith('/') || name.endsWith('\\') || (external & 0x10) !== 0 ? 'dir' : 'file'
    entries.push({ name, kind, mode: unix & 0o7777, method, encrypted: (flags & 1) !== 0, crc, compressedSize, size: fileSize, offset })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/**
 * @param entry - a file entry.
 * @returns whether its data can be read: stored or deflated, not encrypted.
 */
export function readable(entry: ZipFileEntry): boolean {
  return !entry.encrypted && (entry.method === 0 || entry.method === 8)
}

/**
 * @param blob - the archive.
 * @param entry - one of its readable file entries.
 * @returns the entry's data; the stream fails at its end if the data does not match the entry's CRC or size.
 */
export async function entryData(blob: Blob, entry: ZipFileEntry): Promise<ReadableStream<Uint8Array>> {
  const local = await view(blob, entry.offset, 30)
  if (local.getUint32(0, true) !== 0x04034b50) throw new Error(`${entry.name}: a damaged ZIP entry`)
  const start = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true)
  const raw = blob.slice(start, start + entry.compressedSize).stream() as ReadableStream<Uint8Array>
  const data = entry.method === 8
    ? raw.pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>)
    : raw
  let crc = 0
  let size = 0
  return data.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { crc = crc32(crc, chunk); size += chunk.length; controller.enqueue(chunk) },
    flush(controller) {
      if (size !== entry.size || crc !== entry.crc) controller.error(new Error(`${entry.name}: the ZIP entry's data is damaged`))
    },
  }))
}
