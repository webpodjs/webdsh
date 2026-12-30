/**
 * Page plugin of the GitHub sign-in: a Settings page, GitHub, with the account's section as DSH's connector account
 * registry shows it (the `connector.account` Factory: status, Sign in, Sign out, the code to enter on GitHub). The
 * Host half registers the account and runs the sign-in; this half only shows it.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { GitHubSettings } from './GitHubSettings.tsx'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-github'

/** The account's key in the registry (the Host half's). */
export const ACCOUNT_KEY = 'webdsh-github'

/** Required services. */
export const inject = ['slots']

/** Register the Settings page. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'webdsh-github', order: 60,
    // (a name, the same in every language)
    label: () => 'GitHub',
    inject: () => ({ account: ACCOUNT_KEY }),
  }, GitHubSettings)), 'webdsh-github.settings')
}
