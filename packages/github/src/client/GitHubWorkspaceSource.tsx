/** The new Session's Add workspace: Clone from GitHub, into a new folder that becomes the workspace. */
import type { ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { CloneRepoDialog } from './CloneRepoDialog.tsx'
import type { AccountCardDeps } from './GitHubAccountCard.tsx'
import { GitHubMark } from './GitHubMark.tsx'
import type {} from './locales.ts'
import type {} from './workspace-source.ts'

/** The source's id. */
export const GITHUB_SOURCE = 'webdsh-github'

/** Props of the source. */
export type GitHubWorkspaceSourceProps = PropsRuntime<'webdsh.workspace.source'> & PropsLocale<'webdshGitHub'> & AccountCardDeps

/** The source's row, and its dialog once chosen. */
export function GitHubWorkspaceSource(props: GitHubWorkspaceSourceProps): ReactNode {
  const { listing, chosen, row, busy, onPicked, onCancel, account, resolveText, t } = props
  return <>
    {listing ? row({ source: GITHUB_SOURCE, icon: <GitHubMark />, label: t('source.github') }) : null}
    <CloneRepoDialog open={chosen === GITHUB_SOURCE} t={t} busy={busy} account={account} resolveText={resolveText}
      onClose={onCancel} onCloned={(folder) => { onPicked(folder) }} />
  </>
}
