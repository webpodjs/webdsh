/** Session header action: the Session's folder as a ZIP file, beside Open in WebCode. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconDownloadOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { TransferInjected } from './FilesActions.tsx'
import type {} from './locales.ts'

/** Props of the header action. */
export type ExportWorkspaceProps = PropsRuntime<'conversation.session.header.utilities'> & PropsLocale<'webdshTransfer'> & TransferInjected

/** Render the Export button for the Session's folder. */
export function ExportWorkspace(props: ExportWorkspaceProps): ReactNode {
  const { sessionId, useSessions, transfers, t } = props
  const cwd = useSessions((state: SessionListState) => state.byId[sessionId]?.cwd)
  const [exporting, setExporting] = useState<string>()
  if (!cwd) return null
  const label = exporting ?? t('export')
  return (
    <Button variant="ghost" size="sm" icon={<IconDownloadOutlineRegular />} title={label} aria-label={label}
      disabled={exporting !== undefined} onClick={() => { void transfers.downloadFolder(cwd, setExporting) }} />
  )
}
