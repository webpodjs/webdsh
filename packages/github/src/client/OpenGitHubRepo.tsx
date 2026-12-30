/** The workspace list's header action: open a GitHub repository (signing in first) as a new workspace. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { CloneRepoDialog } from './CloneRepoDialog.tsx'
import type { AccountCardDeps } from './GitHubAccountCard.tsx'
import { GitHubMark } from './GitHubMark.tsx'
import type {} from './locales.ts'

/** Props of the header action. */
export type OpenGitHubRepoProps = PropsRuntime<'sidebar.workspaces.header.action'> & PropsLocale<'webdshGitHub'> & AccountCardDeps

/** The header's GitHub button and its dialog. */
export function OpenGitHubRepo({ busy, addWorkspace, account, resolveText, t }: OpenGitHubRepoProps): ReactNode {
  const [open, setOpen] = useState(false)
  const label = t('repo.open')
  return <>
    <Tooltip label={label} side="bottom" delayMs={500} portal>
      <Button icon={<GitHubMark />} aria-label={label} disabled={busy || open} onClick={() => { setOpen(true) }} />
    </Tooltip>
    <CloneRepoDialog open={open} t={t} busy={busy} account={account} resolveText={resolveText}
      onClose={() => { setOpen(false) }}
      onCloned={async (folder) => {
        await addWorkspace(folder)
        setOpen(false)
      }} />
  </>
}
