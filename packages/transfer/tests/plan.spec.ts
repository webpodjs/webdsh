import { describe, expect, it } from 'vitest'
import { folderEntries } from '../src/client/folder.ts'
import { freeName, safeSegments } from '../src/client/names.ts'
import { filesPlan, topFolder, withoutTop, writePlan, zipPlan } from '../src/client/plan.ts'
import { zipEntries } from '../src/client/zip-read.ts'
import { zipStream, type ZipEntry } from '../src/client/zip-write.ts'
import { memoryFs } from './memory-fs.ts'

async function* list(entries: ZipEntry[]): AsyncGenerator<ZipEntry> { yield* entries }
const file = (name: string, content: string, mode = 0o644): ZipEntry => ({ name, mtime: 0, mode, size: content.length, open: () => new Response(content).body! })
const zipOf = async (entries: ZipEntry[]): Promise<Blob> => new Response(zipStream(list(entries))).blob()

describe('names', () => {
  it('keeps paths inside the folder they are written into', () => {
    expect(safeSegments('a/./b//c.txt')).toEqual(['a', 'b', 'c.txt'])
    expect(safeSegments('a\\b.txt')).toEqual(['a', 'b.txt'])
    expect(safeSegments('../x')).toBeUndefined()
    expect(safeSegments('a/../../x')).toBeUndefined()
    expect(safeSegments('/etc/passwd')).toBeUndefined()
    expect(safeSegments('C:/x')).toBeUndefined()
    expect(safeSegments('./')).toBeUndefined()
  })

  it('picks the first free name', async () => {
    const taken = new Set(['a.txt', 'a-2.txt', 'dir'])
    expect(await freeName('a.txt', async n => taken.has(n))).toBe('a-3.txt')
    expect(await freeName('dir', async n => taken.has(n))).toBe('dir-2')
    expect(await freeName('.env', async n => n === '.env')).toBe('.env-2')
  })
})

describe('plans', () => {
  it('finds and strips the one top folder', () => {
    const files = (paths: string[]) => filesPlan(paths.map(p => Object.assign(new File(['x'], p.split('/').pop()!), { webkitRelativePath: p })))
    expect(topFolder(files(['app/a', 'app/src/b']))).toBe('app')
    expect(withoutTop(files(['app/a', 'app/src/b'])).items.map(i => i.segments.join('/'))).toEqual(['a', 'src/b'])
    expect(topFolder(files(['app/a', 'other/b']))).toBeUndefined()
    expect(topFolder(filesPlan([new File(['x'], 'one.txt')]))).toBeUndefined()
  })

  it('leaves out links, unsafe paths and macOS resource forks of an archive', async () => {
    const zip = await zipOf([
      file('app/ok.txt', 'ok'), file('../evil.txt', 'no'), file('__MACOSX/app/._ok.txt', 'fork'),
      { ...file('app/link', 'ok.txt'), mode: 0o777 },
    ])
    // The writer marks every file as a regular one; make the last a link, as Info-ZIP stores one.
    const entries = (await zipEntries(zip)).map(e => e.name === 'app/link' ? { ...e, kind: 'symlink' as const } : e)
    const plan = zipPlan(zip, entries)
    expect(plan.items.map(i => i.segments.join('/'))).toEqual(['app/ok.txt'])
    expect(plan.skipped).toBe(2)
  })

  it('writes an archive into a folder, with directories and executable bits', async () => {
    const zip = await zipOf([{ name: 'app/', mtime: 0, mode: 0o755 }, file('app/bin/run', '#!/bin/sh\n', 0o755), file('app/README', 'hi')])
    const fs = memoryFs({ '/workspace': null })
    const plan = withoutTop(zipPlan(zip, await zipEntries(zip)))
    const result = await writePlan(fs, '/workspace/app', plan)
    expect(result).toMatchObject({ files: 2, bytes: 12, skipped: 0 })
    expect(fs.file('/workspace/app/README')).toBe('hi')
    expect(fs.nodes.get('/workspace/app/bin/run')).toMatchObject({ type: 'file', mode: 0o755 })
  })

  it('renames an upload\'s taken top-level names rather than replace them', async () => {
    const fs = memoryFs({ '/w/a.txt': 'old', '/w/app/x': 'old' })
    const picked = [new File(['new'], 'a.txt'), Object.assign(new File(['y'], 'y'), { webkitRelativePath: 'app/y' })]
    const progress: number[] = []
    const result = await writePlan(fs, '/w', filesPlan(picked), { rename: true, progress: (written) => { progress.push(written) } })
    expect(result.names).toEqual(['a-2.txt', 'app-2'])
    expect(fs.file('/w/a.txt')).toBe('old')
    expect(fs.file('/w/a-2.txt')).toBe('new')
    expect(fs.file('/w/app-2/y')).toBe('y')
    expect(progress.at(-1)).toBe(4)
  })

  it('round-trips a folder through an archive', async () => {
    const source = memoryFs({ '/w/p/a.txt': 'a', '/w/p/d/b.txt': 'b'.repeat(5000), '/w/p/e': null })
    const zip = await new Response(zipStream(folderEntries(source, '/w/p', { files: 0, bytes: 0, skipped: 0 }))).blob()
    const target = memoryFs()
    await writePlan(target, '/x', zipPlan(zip, await zipEntries(zip)))
    expect(target.file('/x/d/b.txt')).toBe('b'.repeat(5000))
    expect(target.nodes.get('/x/e')?.type).toBe('dir')
  })
})
