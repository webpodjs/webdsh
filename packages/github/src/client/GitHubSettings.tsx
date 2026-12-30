/** The GitHub Settings page: the account's section. */
import type { ReactNode } from 'react'
import type { InjectFace, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

/** The page's props: the Factory renderer and the account's key. */
export type GitHubSettingsProps = PropsRuntime<'settings.section'> & PropsRenderFactories & InjectFace<{ readonly account: string }>

/**
 * @param props - the Factory renderer and the account's key.
 * @returns the account's section (nothing until the Host lists the account).
 */
export function GitHubSettings({ renderFactorySlot, account }: GitHubSettingsProps): ReactNode {
  return renderFactorySlot('connector.account', { account, presentation: 'section' })
}
