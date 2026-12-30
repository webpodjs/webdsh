/** The GitHub Settings page: the account card, laid out as the other Settings sections. */
import type { ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { GitHubAccountCard, type AccountCardDeps } from './GitHubAccountCard.tsx'
import type {} from './locales.ts'
import css from './GitHubSettings.module.css'

/** The page's props. */
export type GitHubSettingsProps = PropsRuntime<'settings.section'> & PropsLocale<'webdshGitHub'> & AccountCardDeps

/** @returns the GitHub section. */
export function GitHubSettings({ account, resolveText, t }: GitHubSettingsProps): ReactNode {
  return (
    <section className={css.section}>
      <div className={css.header}>
        <h2 className={css.title}>GitHub</h2>
        <p className={css.intro}>{t('section.intro')}</p>
      </div>
      <GitHubAccountCard account={account} resolveText={resolveText} t={t} />
    </section>
  )
}
