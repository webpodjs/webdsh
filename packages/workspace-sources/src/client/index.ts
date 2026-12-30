/**
 * Page plugin of the workspace surfaces' directory flows. The new Session's Add workspace lists the ways to add a
 * workspace (Choose a folder of the pod, then the sources other packages add on `webdsh.workspace.source`); the
 * workspace list's, the workspace picker's and the workspace dialogs' open the in-app folder dialog, as before. They
 * stand for the flows of the Harness' directory picker chooser, which this bundle turns off.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { en, zh } from './locales.ts'
import { BrowseFlow, SourceFlow } from './SourceFlow.tsx'

export { BROWSE_SOURCE } from './SourceFlow.tsx'
export type { WorkspaceSourceOwnerProps, WorkspaceSourceRow } from './workspace-source.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-workspace-sources'

/** Required services. */
export const inject = ['slots', 'locale']

/** Fill the directory flows. */
export function apply(ctx: Context): void {
  const namespace = 'webdshWorkspaceSources'
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-workspace-sources.copy')
  ctx.effect(() => ctx.slots.inject('conversation.hero.workspace.directoryFlow', () => ctx.slots.register({
    name: 'conversation.hero.workspace.directoryFlow', locale: namespace,
    children: { 'webdsh.workspace.source': { kind: 'list', scope: 'root' } },
  }, SourceFlow)), 'webdsh-workspace-sources.hero')
  for (const slot of ['sidebar.workspaces.directoryFlow', 'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow'] as const) {
    ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({ name: slot }, BrowseFlow)), `webdsh-workspace-sources.${slot}`)
  }
}
