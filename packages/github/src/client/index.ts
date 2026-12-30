/**
 * Page plugin of the GitHub sign-in: the Settings page GitHub (the account card: who is signed in, the sign-in's code,
 * Switch account and Sign out), the workspace list's Open a GitHub repository, and Clone from GitHub among the new
 * Session's ways to add a workspace. The Host half registers the account and runs the sign-in; this half shows it,
 * and clones in the page's pod.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { accountStore } from './account.ts'
import type { AccountCardDeps } from './GitHubAccountCard.tsx'
import { GitHubSettings } from './GitHubSettings.tsx'
import { GitHubWorkspaceSource } from './GitHubWorkspaceSource.tsx'
import { en, zh } from './locales.ts'
import { OpenGitHubRepo } from './OpenGitHubRepo.tsx'
import type {} from './workspace-source.ts'

export { ACCOUNT_KEY, accountModel } from './account.ts'
export { parseRepoInput } from './repos.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-github'

/** Required services: the account's registry (its Remote), slots and copy. */
export const inject = ['slots', 'locale', 'remote', 'remote:connectorAccounts']

/** Register the Settings page, the workspace list's action and the workspace source. */
export function apply(ctx: Context): void {
  const namespace = 'webdshGitHub'
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-github.copy')
  const account = accountStore(ctx)
  ctx.effect(() => async () => { await account.dispose() }, 'webdsh-github.account')
  const deps: AccountCardDeps = { account, resolveText: text => ctx.locale.resolveText(text) }
  const inject = (): AccountCardDeps => deps

  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'webdsh-github', order: 60, locale: namespace,
    // (a name, the same in every language)
    label: () => 'GitHub',
    inject,
  }, GitHubSettings)), 'webdsh-github.settings')
  // After the transfer's Import.
  ctx.effect(() => ctx.slots.inject('sidebar.workspaces.header.action', () => ctx.slots.register({
    name: 'sidebar.workspaces.header.action', id: 'webdsh-github', order: 10, locale: namespace, inject,
  }, OpenGitHubRepo)), 'webdsh-github.open-repository')
  ctx.effect(() => ctx.slots.inject('webdsh.workspace.source', () => ctx.slots.register({
    name: 'webdsh.workspace.source', id: 'webdsh-github', order: 10, locale: namespace, inject,
  }, GitHubWorkspaceSource)), 'webdsh-github.workspace-source')
}
