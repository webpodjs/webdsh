/** The files page's header: upload into the folder it shows, and download that folder as a ZIP file. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconDownloadOutlineRegular, IconUploadOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-files/client'
import type { Transfers } from './actions.ts'
import type {} from './locales.ts'

/** What the plugin gives the header's actions. */
export interface TransferInjected {
  readonly transfers: Transfers
  /** Whether the browser picks folders. */
  readonly folders: boolean
}

/** Props of the files page's actions. */
export type FilesActionsProps = PropsRuntime<'sidebar.right.tab.files.actions'> & PropsLocale<'webdshTransfer'> & TransferInjected

/** Render the upload and download controls of the files page, for a folder of the pod. */
export function FilesActions(props: FilesActionsProps): ReactNode {
  const { absolutePath, hostId, transfers, folders, t } = props
  const [menu, setMenu] = useState(false)
  const [uploading, setUploading] = useState<string>()
  const [downloading, setDownloading] = useState<string>()
  // Another execution host's files are not the pod's.
  if (hostId !== undefined) return null
  const upload = (directory: boolean): void => { void transfers.upload(absolutePath, directory, setUploading) }
  const uploadLabel = uploading ?? t('upload')
  const uploadButton = (
    <Button variant="ghost" size="sm" icon={<IconUploadOutlineRegular />} title={uploadLabel} aria-label={uploadLabel}
      aria-haspopup={folders ? 'menu' : undefined} disabled={uploading !== undefined}
      onClick={() => { if (folders) setMenu(open => !open); else upload(false) }} />
  )
  const downloadLabel = downloading ?? t('download.folder')
  return (
    <>
      {folders
        ? (
          <Menu open={menu} anchor={uploadButton} align="end" portal onClose={() => { setMenu(false) }}
            items={[{ id: 'files', label: t('upload.files') }, { id: 'folder', label: t('upload.folder') }]}
            onSelect={(id) => { setMenu(false); upload(id === 'folder') }} />
        )
        : uploadButton}
      <Button variant="ghost" size="sm" icon={<IconDownloadOutlineRegular />} title={downloadLabel} aria-label={downloadLabel}
        disabled={downloading !== undefined}
        onClick={() => { void transfers.downloadFolder(absolutePath, setDownloading) }} />
    </>
  )
}
