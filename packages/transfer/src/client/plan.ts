/**
 * What an upload or an import writes into the pod, from picked files or a ZIP archive: relative paths checked to stay
 * in the folder they are written into, then written one file at a time, each as a stream.
 */
import { exists, type TransferFs } from './fs.ts'
import { freeName, joinPath, safeSegments } from './names.ts'
import { entryData, readable, type ZipFileEntry } from './zip-read.ts'

/** A directory or a file to write. */
export interface PlanItem {
  readonly segments: readonly string[]
  readonly kind: 'dir' | 'file'
  readonly size: number
  /** Permission bits, 0 for the default. */
  readonly mode: number
  readonly data?: () => Promise<ReadableStream<Uint8Array>>
}

/** The items, and how many entries were left out: links, unsafe paths, encrypted or unknown methods. */
export interface Plan {
  readonly items: readonly PlanItem[]
  readonly skipped: number
}

/** What a write did. */
export interface PlanResult {
  readonly files: number
  readonly dirs: number
  readonly bytes: number
  readonly skipped: number
  /** The names written at the top of the folder, after renaming any that were taken. */
  readonly names: readonly string[]
}

/** The resource forks macOS's Archive Utility adds to an archive, of no use in a pod. */
const MACOS_FORKS = '__MACOSX'

/**
 * @param blob - the archive.
 * @param entries - its entries (`zipEntries`).
 * @returns its directories and readable regular files.
 */
export function zipPlan(blob: Blob, entries: readonly ZipFileEntry[]): Plan {
  const items: PlanItem[] = []
  let skipped = 0
  for (const entry of entries) {
    const segments = safeSegments(entry.name)
    if (segments?.[0] === MACOS_FORKS) continue
    if (segments === undefined || entry.kind === 'symlink' || (entry.kind === 'file' && !readable(entry))) { skipped++; continue }
    items.push(entry.kind === 'dir'
      ? { segments, kind: 'dir', size: 0, mode: entry.mode }
      : { segments, kind: 'file', size: entry.size, mode: entry.mode, data: () => entryData(blob, entry) })
  }
  return { items, skipped }
}

/**
 * @param files - picked files; a folder's carry their path below the folder's parent (`webkitRelativePath`).
 * @returns the files.
 */
export function filesPlan(files: readonly File[]): Plan {
  const items: PlanItem[] = []
  let skipped = 0
  for (const file of files) {
    const segments = safeSegments(file.webkitRelativePath || file.name)
    if (segments === undefined) { skipped++; continue }
    items.push({ segments, kind: 'file', size: file.size, mode: 0, data: async () => file.stream() as ReadableStream<Uint8Array> })
  }
  return { items, skipped }
}

/**
 * @param plan - a plan.
 * @returns the one folder every item is in (or is), when there is one: a picked folder, an archive of one folder.
 */
export function topFolder(plan: Plan): string | undefined {
  const top = plan.items[0]?.segments[0]
  if (top === undefined) return undefined
  let below = false
  for (const item of plan.items) {
    if (item.segments[0] !== top) return undefined
    if (item.segments.length > 1) below = true
    else if (item.kind !== 'dir') return undefined
  }
  return below ? top : undefined
}

/**
 * @param plan - a plan with a top folder.
 * @returns the plan of that folder's contents.
 */
export function withoutTop(plan: Plan): Plan {
  return { items: plan.items.filter(i => i.segments.length > 1).map(i => ({ ...i, segments: i.segments.slice(1) })), skipped: plan.skipped }
}

/**
 * Write a plan into a folder of the pod, making the directories on the way. Existing files are overwritten, unless
 * `rename` renames each top-level name that is taken (`name-2`), so an upload never replaces what is there.
 * @param fs - the pod's files.
 * @param root - absolute folder path; made if missing.
 * @param plan - what to write.
 * @param options - `rename`; `signal` stops between and within files; `progress` reports bytes written of the total.
 * @returns what was written.
 */
export async function writePlan(fs: TransferFs, root: string, plan: Plan, options: {
  readonly rename?: boolean
  readonly signal?: AbortSignal
  readonly progress?: (written: number, total: number) => void
} = {}): Promise<PlanResult> {
  const { signal, progress } = options
  const total = plan.items.reduce((sum, item) => sum + item.size, 0)
  const made = new Set<string>()
  const mkdir = async (path: string): Promise<void> => {
    if (made.has(path)) return
    await fs.mkdir(path, { recursive: true })
    made.add(path)
  }
  await mkdir(root)
  const top = new Map<string, string>()
  for (const item of plan.items) {
    const name = item.segments[0]!
    if (top.has(name)) continue
    const chosen = new Set(top.values())
    top.set(name, options.rename === true ? await freeName(name, async n => chosen.has(n) || exists(fs, joinPath(root, n))) : name)
  }
  let files = 0
  let dirs = 0
  let written = 0
  for (const item of plan.items) {
    signal?.throwIfAborted()
    const segments = [top.get(item.segments[0]!)!, ...item.segments.slice(1)]
    const path = joinPath(root, segments.join('/'))
    if (item.kind === 'dir') {
      await mkdir(path)
      dirs++
      continue
    }
    if (segments.length > 1) await mkdir(joinPath(root, segments.slice(0, -1).join('/')))
    const data = (await item.data!()).pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        signal?.throwIfAborted()
        written += chunk.length
        progress?.(written, total)
        controller.enqueue(chunk)
      },
    }))
    await fs.writeFile(path, data, { durable: false, ...(item.mode & 0o777 ? { mode: item.mode & 0o777 } : {}) })
    files++
  }
  await fs.sync?.()
  return { files, dirs, bytes: written, skipped: plan.skipped, names: [...new Set(top.values())] }
}
