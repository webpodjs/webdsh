/** The workspace list's header action: import a workspace from a ZIP file or a folder of the user's. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconUploadOutlineRegular, Menu, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { TransferInjected } from './FilesActions.tsx'
import type {} from './locales.ts'

/** Props of the header action. */
export type ImportWorkspaceProps = PropsRuntime<'sidebar.workspaces.header.action'> & PropsLocale<'webdshTransfer'> & TransferInjected

/** Render the Import workspace button and its choice of source. */
export function ImportWorkspace(props: ImportWorkspaceProps): ReactNode {
  const { busy, addWorkspace, transfers, folders, t } = props
  const [menu, setMenu] = useState(false)
  const [importing, setImporting] = useState<string>()
  const start = (kind: 'zip' | 'folder'): void => { void transfers.importWorkspace(kind, addWorkspace, setImporting) }
  const label = importing ?? t('import')
  const button = (
    <Button icon={<IconUploadOutlineRegular />} aria-label={label} aria-haspopup={folders ? 'menu' : undefined}
      disabled={busy || importing !== undefined}
      onClick={() => { if (folders) setMenu(open => !open); else start('zip') }} />
  )
  const anchor = <Tooltip label={label} side="bottom">{button}</Tooltip>
  if (!folders) return anchor
  return (
    <Menu open={menu} anchor={anchor} portal onClose={() => { setMenu(false) }}
      items={[{ id: 'zip', label: t('import.zip') }, { id: 'folder', label: t('import.folder') }]}
      onSelect={(id) => { setMenu(false); start(id === 'folder' ? 'folder' : 'zip') }} />
  )
}
