/** The new Session's Add workspace: Import a ZIP file, Import a folder (into a new folder that becomes the workspace). */
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconUploadOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TransferInjected } from './FilesActions.tsx'
import type {} from './locales.ts'
import type {} from './workspace-source.ts'

/** The sources' ids. */
export const ZIP_SOURCE = 'webdsh-transfer.zip'
export const FOLDER_SOURCE = 'webdsh-transfer.folder'

/** Props of the sources. */
export type ImportWorkspaceSourceProps = PropsRuntime<'webdsh.workspace.source'> & PropsLocale<'webdshTransfer'> & TransferInjected

/** The two import rows, and the import's progress once one is chosen. */
export function ImportWorkspaceSource(props: ImportWorkspaceSourceProps): ReactNode {
  const { listing, chosen, row, onPicked, onCancel, transfers, folders, t } = props
  const [progress, setProgress] = useState<string>()
  // The import this occurrence runs; one cancelled (or replaced) no longer reports.
  const current = useRef<object | undefined>(undefined)
  const mine = chosen === ZIP_SOURCE || chosen === FOLDER_SOURCE
  useEffect(() => { if (!mine) setProgress(undefined) }, [mine])

  const start = (kind: 'zip' | 'folder'): void => {
    const run = {}
    current.current = run
    let added = false
    // (in the row's click: the file picker needs its user activation)
    void transfers.importWorkspace(kind, async (path) => {
      if (current.current !== run) return false
      added = true
      onPicked(path)
      return true
    }, setProgress).finally(() => {
      if (current.current !== run) return
      current.current = undefined
      if (!added) onCancel()
    })
  }
  const cancel = (): void => {
    current.current = undefined
    onCancel()
  }
  return <>
    {listing ? row({ source: ZIP_SOURCE, icon: <IconUploadOutlineRegular size={16} />, label: t('source.zip'), onChoose: () => { start('zip') } }) : null}
    {listing && folders
      ? row({ source: FOLDER_SOURCE, icon: <IconUploadOutlineRegular size={16} />, label: t('source.folder'), onChoose: () => { start('folder') } })
      : null}
    <Modal open={mine} onClose={progress === undefined ? cancel : () => {}} title={t('import')} closeLabel={t('cancel')}
      description={progress ?? t('source.picking')}
      footer={progress === undefined ? <Button variant="ghost" onClick={cancel}>{t('cancel')}</Button> : undefined} />
  </>
}
