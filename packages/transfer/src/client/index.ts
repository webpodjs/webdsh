/**
 * Page plugin: files between the user's machine and the page's pod. The files page uploads files and folders into the
 * folder it shows and downloads that folder as a ZIP file; its tree's menus do the same for a folder, and download a
 * file too large for the Client's own download. The workspace list imports a workspace from a ZIP file or a folder, as
 * does the new Session's Add workspace, and the Session header exports the Session's folder as a ZIP file. Everything
 * streams through the pod's files (`globalThis.__WEBDSH__.pod`), one file at a time.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import { IconDownloadOutlineRegular, IconUploadOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { transfers, type Translate } from './actions.ts'
import { canPickFolder } from './browser.ts'
import { ExportWorkspace } from './ExportWorkspace.tsx'
import { FilesActions, type TransferInjected } from './FilesActions.tsx'
import { ImportWorkspace } from './ImportWorkspace.tsx'
import { ImportWorkspaceSource } from './ImportWorkspaceSource.tsx'
import { en, zh } from './locales.ts'
import { joinPath } from './names.ts'
import { pageFs } from './page-pod.ts'
import type {} from './workspace-source.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-transfer'

/** Required services. */
export const inject = ['slots', 'locale', 'sessions', 'contextMenus']

/**
 * The Client's own Download reads a whole file over the Remote, up to the workspace files service's complete-file cap
 * (`maxFileBytes`, 32 MiB). A larger file gets this package's Download, which streams it from the pod.
 */
export const CLIENT_DOWNLOAD_LIMIT = 32 * 1024 * 1024

/** Register the controls and menu entries. */
export function apply(ctx: Context): void {
  const namespace = 'webdshTransfer'
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-transfer.copy')
  const t = ctx.locale.bind(namespace) as Translate
  const fs = pageFs()
  const all = transfers({ fs, t, notify: (text, success, action) => { ctx.contextMenus.notify(text, success, action) } })
  const injected: TransferInjected = { transfers: all, folders: canPickFolder() }
  const inject = (): TransferInjected => injected

  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.files.actions', () => ctx.slots.register({
    name: 'sidebar.right.tab.files.actions', id: 'webdsh-transfer', locale: namespace, inject,
  }, FilesActions)), 'webdsh-transfer.files')
  ctx.effect(() => ctx.slots.inject('sidebar.workspaces.header.action', () => ctx.slots.register({
    name: 'sidebar.workspaces.header.action', id: 'webdsh-transfer', locale: namespace, inject,
  }, ImportWorkspace)), 'webdsh-transfer.import')
  // The new Session's Add workspace: after Clone from GitHub (10).
  ctx.effect(() => ctx.slots.inject('webdsh.workspace.source', () => ctx.slots.register({
    name: 'webdsh.workspace.source', id: 'webdsh-transfer', order: 20, locale: namespace, inject,
  }, ImportWorkspaceSource)), 'webdsh-transfer.workspace-source')
  // Before Open in WebCode (-9).
  ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities', id: 'webdsh-transfer', order: -10, locale: namespace, inject,
  }, ExportWorkspace)), 'webdsh-transfer.export')

  ctx.effect(() => ctx.slots.inject('contextMenu.icon', function* () {
    yield ctx.slots.register({ name: 'contextMenu.icon', key: 'webdsh-transfer.upload' }, IconUploadOutlineRegular)
    yield ctx.slots.register({ name: 'contextMenu.icon', key: 'webdsh-transfer.download' }, IconDownloadOutlineRegular)
  }), 'webdsh-transfer.icons')

  // A tree row's path, absolute; a relative one is the Session's folder's.
  const absolute = (sessionId: string, path: string): string | undefined => {
    if (path.startsWith('/')) return path
    const cwd = ctx.sessions.list.getSnapshot().byId[sessionId as never]?.cwd
    return cwd ? joinPath(cwd, path) : undefined
  }
  ctx.effect(() => ctx.contextMenus.register({
    id: 'webdsh-transfer.directory', target: 'directory', order: 300,
    resolve: ({ sessionId, path, hostId }) => {
      const dir = hostId === undefined ? absolute(sessionId, path) : undefined
      if (dir === undefined) return []
      return [
        { id: 'upload', icon: { key: 'webdsh-transfer.upload' }, label: t('upload.here'),
          run: () => { void all.upload(dir, false) } },
        ...injected.folders ? [{ id: 'uploadFolder', icon: { key: 'webdsh-transfer.upload' }, label: t('upload.folderHere'),
          run: () => { void all.upload(dir, true) } }] : [],
        { id: 'download', icon: { key: 'webdsh-transfer.download' }, label: t('download.folder'),
          run: () => { void all.downloadFolder(dir) } },
      ]
    },
  }), 'webdsh-transfer.directory-menu')
  ctx.effect(() => ctx.contextMenus.register({
    id: 'webdsh-transfer.file', target: 'file', order: 210,
    resolve: async ({ sessionId, path, hostId }, signal) => {
      const file = hostId === undefined ? absolute(sessionId, path) : undefined
      if (file === undefined) return []
      const stat = await fs.lstat(file).catch((_missing: unknown) => undefined)
      signal.throwIfAborted()
      if (stat?.type !== 'file' || stat.size <= CLIENT_DOWNLOAD_LIMIT) return []
      return [{ id: 'download', icon: { key: 'webdsh-transfer.download' }, label: t('download.large'),
        run: () => { void all.downloadFile(file) } }]
    },
  }), 'webdsh-transfer.file-menu')
}
