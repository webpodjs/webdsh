/** A copy of a workspace folder for WebCode: its files within fixed limits. */

/** Most files a copy takes. */
export const MAX_FILES = 2000
/** Largest file a copy takes; larger ones are left out. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
/** Most bytes a copy takes in all. */
export const MAX_TOTAL_BYTES = 50 * 1024 * 1024
/** Directories a copy never descends into: dependencies and version control, which WebCode makes again. */
export const EXCLUDED_DIRECTORIES: ReadonlySet<string> = new Set(['node_modules', '.git'])

/** The part of `pod.fs` a copy reads. */
export interface CopyFs {
  readdir(path: string): Promise<{ name: string; type: string }[]>
  lstat(path: string): Promise<{ type: string; size: number }>
  readFile(path: string): Promise<Uint8Array>
}

/** What a copy took and what it left out. */
export interface FolderCopy {
  /** Paths relative to the folder, `/`-separated. */
  readonly files: Record<string, Uint8Array>
  readonly bytes: number
  /** Files left out: too large, or past the file or byte limit. */
  readonly skipped: number
  /** Whether the file or byte limit stopped the copy before the end of the folder. */
  readonly truncated: boolean
}

/**
 * Copy a folder's regular files, depth first in name order; symbolic links and excluded directories are not followed.
 * @param fs - the pod's files.
 * @param root - absolute folder path.
 * @param signal - stops the copy.
 * @returns the files and what was left out.
 */
export async function copyFolder(fs: CopyFs, root: string, signal?: AbortSignal): Promise<FolderCopy> {
  const files: Record<string, Uint8Array> = {}
  let count = 0
  let bytes = 0
  let skipped = 0
  let truncated = false
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = (await fs.readdir(dir)).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      signal?.throwIfAborted()
      if (truncated) return
      const path = `${dir === '/' ? '' : dir}/${entry.name}`
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.type === 'dir') {
        if (!EXCLUDED_DIRECTORIES.has(entry.name)) await walk(path, relative)
        continue
      }
      if (entry.type !== 'file') continue
      const { size } = await fs.lstat(path)
      if (size > MAX_FILE_BYTES) { skipped++; continue }
      if (count >= MAX_FILES || bytes + size > MAX_TOTAL_BYTES) { truncated = true; skipped++; return }
      files[relative] = await fs.readFile(path)
      count++
      bytes += size
    }
  }
  await walk(root.length > 1 ? root.replace(/\/+$/u, '') : root, '')
  return { files, bytes, skipped, truncated }
}

/**
 * The repository WebCode can clone for a folder: its `origin` remote on a public host.
 * @param gitConfig - text of the folder's `.git/config`.
 * @returns `host/owner/name` for `?repo=`, or undefined without a usable origin.
 */
export function originRepository(gitConfig: string): string | undefined {
  let inOrigin = false
  for (const raw of gitConfig.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line.startsWith('[')) { inOrigin = /^\[remote\s+"origin"\]$/u.test(line); continue }
    if (!inOrigin) continue
    const match = /^url\s*=\s*(.+)$/u.exec(line)
    if (match === null) continue
    const url = match[1]!.trim()
    const scp = /^[\w.-]+@([\w.-]+):([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/u.exec(url)
    if (scp !== null) return `${scp[1]}/${scp[2]}`
    const https = /^https?:\/\/(?:[^@/]+@)?([\w.-]+)\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/u.exec(url)
    return https === null ? undefined : `${https[1]}/${https[2]}`
  }
  return undefined
}
