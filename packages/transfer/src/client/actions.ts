/** The transfers, from a user's gesture to their notice: uploads, downloads, a workspace's import and export. */
import { pickFiles, saveStream, type SaveResult } from './browser.ts'
import { folderEntries, type FolderTally } from './folder.ts'
import { exists, type TransferFs } from './fs.ts'
import { baseName, freeName, joinPath } from './names.ts'
import { filesPlan, topFolder, withoutTop, writePlan, zipPlan, type Plan } from './plan.ts'
import { zipEntries } from './zip-read.ts'
import { zipStream } from './zip-write.ts'
import type { WebdshTransferKey } from './locales.ts'

/** Where an imported workspace's folder is made: the pod's persistent workspace. */
export const IMPORT_ROOT = '/workspace'

/** Localized copy, with `{name}` parameters. */
export type Translate = (key: WebdshTransferKey, params?: Record<string, string>) => string

/** A notice outside the surface that started the transfer, with an optional action (a fresh gesture). */
export type Notify = (text: string, success: boolean, action?: { readonly label: string; readonly run: () => void; readonly failureLabel: string }) => void

/** What the transfers need of the page. */
export interface TransferDeps {
  readonly fs: TransferFs
  readonly t: Translate
  readonly notify: Notify
}

/** A transfer's progress, for the control that started it: a line to show, or undefined once it ended. */
export type Progress = (line: string | undefined) => void

const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)
const percent = (written: number, total: number): string => String(total > 0 ? Math.floor(written * 100 / total) : 100)

/** The transfers of one page. */
export interface Transfers {
  /** Pick files (or a folder) and upload them into a folder of the pod; taken names are kept, the new ones renamed. */
  upload(dir: string, directory: boolean, progress?: Progress): Promise<void>
  /** Download a folder of the pod as a ZIP file. */
  downloadFolder(path: string, progress?: Progress): Promise<void>
  /** Download a file of the pod, streamed. */
  downloadFile(path: string, progress?: Progress): Promise<void>
  /**
   * Pick a ZIP file or a folder, write it into a new folder under {@link IMPORT_ROOT}, and add that as a workspace.
   * @param add - adds a workspace for a directory; false when it was refused.
   */
  importWorkspace(kind: 'zip' | 'folder', add: (path: string) => Promise<boolean>, progress?: Progress): Promise<void>
}

/**
 * @param deps - the pod's files, copy and notices.
 * @returns the page's transfers.
 */
export function transfers({ fs, t, notify }: TransferDeps): Transfers {
  const delivered = (result: SaveResult, name: string): void => {
    if (result.status === 'cancelled') return
    if (result.status === 'ready') {
      notify(t('save.ready', { name }), true, { label: t('save'), run: result.deliver, failureLabel: t('download.failed', { reason: '' }) })
      return
    }
    notify(t(result.status === 'saved' ? 'saved' : 'downloading', { name }), true)
  }
  const tallied = (tally: FolderTally, name: string): void => {
    if (tally.skipped > 0) notify(t('download.skipped', { name, count: String(tally.skipped) }), true)
  }

  const write = async (root: string, plan: Plan, rename: boolean, line: (p: string) => string, progress?: Progress) =>
    writePlan(fs, root, plan, { rename, progress: (written, total) => progress?.(line(percent(written, total))) })

  return {
    async upload(dir, directory, progress) {
      const picked = await pickFiles({ directory })
      if (picked.length === 0) return
      const name = baseName(dir)
      try {
        progress?.(t('uploading', { percent: '0' }))
        const result = await write(dir, filesPlan(picked), true, p => t('uploading', { percent: p }), progress)
        notify(t(result.files === 1 ? 'uploaded.one' : 'uploaded', { count: String(result.files), name }), true)
      } catch (error) {
        notify(t('upload.failed', { reason: reason(error) }), false)
      } finally {
        progress?.(undefined)
      }
    },

    async downloadFolder(path, progress) {
      const name = `${baseName(path)}.zip`
      const tally: FolderTally = { files: 0, bytes: 0, skipped: 0 }
      try {
        const result = await saveStream(name, 'application/zip', () => {
          progress?.(t('packing', { name }))
          return zipStream(folderEntries(fs, path, tally))
        })
        delivered(result, name)
        if (result.status !== 'cancelled') tallied(tally, name)
      } catch (error) {
        notify(t('download.failed', { reason: reason(error) }), false)
      } finally {
        progress?.(undefined)
      }
    },

    async downloadFile(path, progress) {
      const name = baseName(path)
      try {
        const result = await saveStream(name, 'application/octet-stream', () => {
          progress?.(t('downloading', { name }))
          return fs.createReadStream(path)
        })
        delivered(result, name)
      } catch (error) {
        notify(t('download.failed', { reason: reason(error) }), false)
      } finally {
        progress?.(undefined)
      }
    },

    async importWorkspace(kind, add, progress) {
      const picked = await pickFiles(kind === 'zip' ? { accept: '.zip,application/zip', multiple: false } : { directory: true })
      if (picked.length === 0) return
      try {
        progress?.(t('importing', { percent: '0' }))
        let plan: Plan
        let wanted: string
        if (kind === 'zip') {
          const zip = picked[0]!
          plan = zipPlan(zip, await zipEntries(zip))
          wanted = zip.name.replace(/\.zip$/iu, '') || 'workspace'
        } else {
          plan = filesPlan(picked)
          wanted = 'workspace'
        }
        const top = topFolder(plan)
        if (top !== undefined) { plan = withoutTop(plan); wanted = top }
        const root = joinPath(IMPORT_ROOT, await freeName(wanted, n => exists(fs, joinPath(IMPORT_ROOT, n))))
        const result = await write(root, plan, false, p => t('importing', { percent: p }), progress)
        if (result.skipped > 0) notify(t('import.skipped', { count: String(result.skipped) }), true)
        progress?.(undefined)
        if (!await add(root)) notify(t('import.notAdded', { path: root }), false)
      } catch (error) {
        notify(t('import.failed', { reason: reason(error) }), false)
      } finally {
        progress?.(undefined)
      }
    },
  }
}
