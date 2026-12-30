/** A folder of the pod as ZIP entries, and what an archive of it leaves out. */
import type { TransferFs } from './fs.ts'
import type { ZipEntry } from './zip-write.ts'

/** What an archive of a folder took and left out, counted as it is read. */
export interface FolderTally {
  files: number
  bytes: number
  /** Symbolic links and other entries that are neither files nor directories. */
  skipped: number
}

/**
 * The folder's directories and regular files, depth first in name order. Symbolic links are left out, not followed.
 * @param fs - the pod's files.
 * @param root - absolute folder path.
 * @param tally - counts what was taken and left out.
 * @param signal - stops the walk.
 * @returns the entries, read as they are asked for.
 */
export async function* folderEntries(fs: TransferFs, root: string, tally: FolderTally, signal?: AbortSignal): AsyncGenerator<ZipEntry> {
  const base = root.length > 1 ? root.replace(/\/+$/u, '') : root
  const walk = async function* (dir: string, prefix: string): AsyncGenerator<ZipEntry> {
    const entries = (await fs.readdir(dir)).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      signal?.throwIfAborted()
      const path = `${dir === '/' ? '' : dir}/${entry.name}`
      const name = `${prefix}${entry.name}`
      if (entry.type !== 'dir' && entry.type !== 'file') { tally.skipped++; continue }
      const stat = await fs.lstat(path)
      if (entry.type === 'dir') {
        yield { name: `${name}/`, mtime: stat.mtime, mode: stat.mode & 0o7777 || 0o755 }
        yield* walk(path, `${name}/`)
        continue
      }
      tally.files++
      tally.bytes += stat.size
      yield { name, mtime: stat.mtime, mode: stat.mode & 0o7777 || 0o644, size: stat.size, open: () => fs.createReadStream(path) }
    }
  }
  yield* walk(base, '')
}
