import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crc32 } from '../src/client/crc32.ts'
import { folderEntries, type FolderTally } from '../src/client/folder.ts'
import { entryData, zipEntries } from '../src/client/zip-read.ts'
import { zipStream, type ZipEntry } from '../src/client/zip-write.ts'
import { memoryFs } from './memory-fs.ts'

const has = (command: string): boolean => {
  try { execFileSync(command, ['-v'], { stdio: 'ignore' }); return true } catch { return false }
}

async function* list(entries: ZipEntry[]): AsyncGenerator<ZipEntry> { yield* entries }

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const text = async (stream: ReadableStream<Uint8Array>): Promise<string> => new Response(stream).text()

describe('crc32', () => {
  it('is ZIP\'s CRC, in pieces as whole', () => {
    expect(crc32(0, bytes('123456789'))).toBe(0xCBF43926)
    expect(crc32(crc32(0, bytes('12345')), bytes('6789'))).toBe(0xCBF43926)
  })
})

describe('zipStream and zipEntries', () => {
  const fs = memoryFs({
    '/w/app/README.md': '# app\n',
    '/w/app/src/main.ts': 'console.log("hi")\n'.repeat(100),
    '/w/app/empty': null,
    '/w/app/link': { symlink: 'README.md' },
    '/w/app/名前.txt': 'utf-8',
  })

  it('reads back what it wrote: directories, files, modes, UTF-8 names; links left out', async () => {
    const tally: FolderTally = { files: 0, bytes: 0, skipped: 0 }
    const zip = await new Response(zipStream(folderEntries(fs, '/w/app/', tally))).blob()
    expect(tally).toMatchObject({ files: 3, skipped: 1 })
    const entries = await zipEntries(zip)
    expect(entries.map(e => [e.name, e.kind, e.mode.toString(8)])).toEqual([
      ['README.md', 'file', '644'], ['empty/', 'dir', '755'], ['src/', 'dir', '755'], ['src/main.ts', 'file', '644'], ['名前.txt', 'file', '644'],
    ])
    const main = entries.find(e => e.name === 'src/main.ts')!
    expect(main.method).toBe(8)
    expect(main.compressedSize).toBeLessThan(main.size)
    expect(await text(await entryData(zip, main))).toBe(fs.file('/w/app/src/main.ts'))
  })

  it('fails an entry whose data does not match its CRC', async () => {
    const zip = new Uint8Array(await new Response(zipStream(list([{ name: 'a.txt', mtime: 0, mode: 0o644, size: 5, open: () => new Response('hello').body! }]))).arrayBuffer())
    const entries = await zipEntries(new Blob([zip]))
    const damaged = { ...entries[0]!, crc: entries[0]!.crc ^ 1 }
    await expect(text(await entryData(new Blob([zip]), damaged))).rejects.toThrow(/damaged/u)
  })

  it.skipIf(!has('unzip'))('writes archives that unzip tests and unpacks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'transfer-'))
    try {
      const zip = join(dir, 'app.zip')
      writeFileSync(zip, new Uint8Array(await new Response(zipStream(folderEntries(fs, '/w/app', { files: 0, bytes: 0, skipped: 0 }))).arrayBuffer()))
      expect(execFileSync('unzip', ['-t', zip], { encoding: 'utf8' })).toContain('No errors detected')
      execFileSync('unzip', ['-q', zip, '-d', join(dir, 'out')])
      expect(readFileSync(join(dir, 'out', 'src', 'main.ts'), 'utf8')).toBe(fs.file('/w/app/src/main.ts'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.skipIf(!has('zip'))('reads archives zip writes, stored and deflated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'transfer-'))
    try {
      writeFileSync(join(dir, 'a.txt'), 'a'.repeat(1000))
      writeFileSync(join(dir, 'b.bin'), new Uint8Array([1, 2, 3]))
      execFileSync('zip', ['-q', '-X', 'out.zip', 'a.txt'], { cwd: dir })
      execFileSync('zip', ['-q', '-X', '-0', 'out.zip', 'b.bin'], { cwd: dir })
      const zip = new Blob([readFileSync(join(dir, 'out.zip'))])
      const entries = await zipEntries(zip)
      expect(entries.map(e => [e.name, e.method])).toEqual([['a.txt', 8], ['b.bin', 0]])
      expect(await text(await entryData(zip, entries[0]!))).toBe('a'.repeat(1000))
      expect([...new Uint8Array(await new Response(await entryData(zip, entries[1]!)).arrayBuffer())]).toEqual([1, 2, 3])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads ZIP64 records and fields', async () => {
    // A ZIP64 archive by hand: a stored file whose central sizes and offset are in the ZIP64 extra field.
    const data = bytes('zip64')
    const name = bytes('big.txt')
    const crc = crc32(0, data)
    const parts: number[] = []
    const u16 = (v: number) => { parts.push(v & 0xFF, (v >>> 8) & 0xFF) }
    const u32 = (v: number) => { u16(v & 0xFFFF); u16(v >>> 16) }
    const u64 = (v: number) => { u32(v); u32(0) }
    u32(0x04034b50); u16(45); u16(0); u16(0); u16(0); u16(0); u32(crc); u32(5); u32(5); u16(name.length); u16(0); parts.push(...name, ...data)
    const cd = parts.length
    u32(0x02014b50); u16((3 << 8) | 45); u16(45); u16(0); u16(0); u16(0); u16(0); u32(crc); u32(0xFFFFFFFF); u32(0xFFFFFFFF)
    u16(name.length); u16(28); u16(0); u16(0); u16(0); u32((0o100755 << 16) >>> 0); u32(0xFFFFFFFF); parts.push(...name)
    u16(1); u16(24); u64(5); u64(5); u64(0)
    const cdSize = parts.length - cd
    const record = parts.length
    u32(0x06064b50); u64(44); u16(45); u16(45); u32(0); u32(0); u64(1); u64(1); u64(cdSize); u64(cd)
    u32(0x07064b50); u32(0); u64(record); u32(1)
    u32(0x06054b50); u16(0); u16(0); u16(0xFFFF); u16(0xFFFF); u32(0xFFFFFFFF); u32(0xFFFFFFFF); u16(0)
    const zip = new Blob([new Uint8Array(parts)])
    const [entry] = await zipEntries(zip)
    expect(entry).toMatchObject({ name: 'big.txt', kind: 'file', mode: 0o755, size: 5, offset: 0 })
    expect(await text(await entryData(zip, entry!))).toBe('zip64')
  })

  it('refuses what is not a ZIP file', async () => {
    await expect(zipEntries(new Blob(['not a zip']))).rejects.toThrow(/not a ZIP file/u)
  })
})
