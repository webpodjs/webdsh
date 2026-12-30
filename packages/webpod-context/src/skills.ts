/**
 * The WebPod skills: copies of this package's skills/ in a directory of the workspace, where the user can read and
 * change them and DSH's skill-filesystem provider finds them. Each start refreshes them, and leaves a file alone that
 * the user changed: `.webdsh-skills.json` records what was written last, by its hash.
 */
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

/** The record of the files written, in the target directory. */
export const MANIFEST = '.webdsh-skills.json'

interface Manifest { readonly files: Record<string, string> }

/** What a sync did, by path relative to the target. */
export interface SyncResult {
  readonly written: string[]
  /** Changed by the user since the last sync: left as they are. */
  readonly kept: string[]
  readonly removed: string[]
}

const hash = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

async function readOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await listFiles(path))
    else if (entry.isFile()) out.push(path)
  }
  return out
}

async function readManifest(target: string): Promise<Manifest> {
  const data = await readOrNull(join(target, MANIFEST))
  if (data === null) return { files: {} }
  try {
    const parsed = JSON.parse(data.toString('utf8')) as Partial<Manifest>
    return { files: typeof parsed.files === 'object' && parsed.files !== null ? parsed.files : {} }
  } catch {
    return { files: {} }
  }
}

/** Removes the directories between `file` and `target` that are now empty. */
async function pruneEmpty(target: string, file: string): Promise<void> {
  for (let dir = dirname(file); dir !== target && dir.startsWith(target + sep); dir = dirname(dir)) {
    try {
      await rmdir(dir)
    } catch {
      return
    }
  }
}

/**
 * Brings `target` up to `source`: a file that is missing, or that is as the last sync wrote it, is written; one the user
 * changed stays; a file an earlier sync wrote that `source` no longer has is removed, unless the user changed it.
 */
export async function syncSkills(source: string, target: string): Promise<SyncResult> {
  const manifest = await readManifest(target)
  const recorded: Record<string, string> = {}
  const result: SyncResult = { written: [], kept: [], removed: [] }
  const shipped = new Set<string>()
  for (const file of await listFiles(source)) {
    const rel = relative(source, file).split(sep).join('/')
    shipped.add(rel)
    const data = await readFile(file)
    const want = hash(data)
    const dest = join(target, rel)
    const current = await readOrNull(dest)
    const have = current === null ? null : hash(current)
    if (have === want) {
      recorded[rel] = want
    } else if (have === null || have === manifest.files[rel]) {
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, data)
      recorded[rel] = want
      result.written.push(rel)
    } else {
      // The user's version: it is not WebDSH's to replace, nor to remove later.
      result.kept.push(rel)
    }
  }
  for (const [rel, written] of Object.entries(manifest.files)) {
    if (shipped.has(rel)) continue
    const dest = join(target, rel)
    const current = await readOrNull(dest)
    if (current === null) continue
    if (hash(current) === written) {
      await rm(dest)
      await pruneEmpty(target, dest)
      result.removed.push(rel)
    }
  }
  await mkdir(target, { recursive: true })
  await writeFile(join(target, MANIFEST), JSON.stringify({ files: recorded }, null, 2) + '\n')
  return result
}
