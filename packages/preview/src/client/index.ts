/**
 * Page plugin of the preview: the Browser tab that previews the pod's ports at their localhost
 * addresses (taking over the upstream Browser tab kind), its list of listening ports, and the
 * card of the `open_preview` tool, which opens the tab when the tool returns.
 */
import type { Context } from '@deepseek-ai/cordis'
import { GuideArtworkBrowser } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import { en, zh } from './locales.ts'
import { PreviewBrowser } from './PreviewBrowser.tsx'
import { OpenPreviewCard } from './OpenPreviewCard.tsx'
import type { History } from './navigation.ts'
import { pageNet } from './page-pod.ts'

export type { PreviewListen, PreviewNet } from './pod.ts'

/** Tab-type identity and keyed slot key. */
export const PREVIEW_BROWSER_ID = '@webdsh/dsh-preview/browser'
/** Wire name of the Host tool whose card this plugin renders. */
export const OPEN_PREVIEW_TOOL = 'open_preview'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-preview'

/** Required services. */
export const inject = ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs']

/** Register the Browser type, its body, and the `open_preview` card. */
export function apply(ctx: Context): void {
  const namespace = 'webdshPreview'
  const t = ctx.locale.bind(namespace)
  const net = pageNet()
  const histories = new Map<string, History>()
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-preview.copy')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: PREVIEW_BROWSER_ID,
    kind: 'browser',
    multiple: true,
    priority: 'extension',
    title: () => t('type.label'),
    guide: [{ id: 'new', order: 30, title: () => t('guide.title'), description: () => t('guide.description'), icon: GuideArtworkBrowser }],
  }), 'webdsh-preview.type')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: PREVIEW_BROWSER_ID, locale: namespace,
    inject: () => ({ net, histories }),
  }, PreviewBrowser)), 'webdsh-preview.body')
  ctx.effect(() => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview', key: OPEN_PREVIEW_TOOL, locale: namespace,
    inject: () => ({ openPreview: (url: string) => { ctx.sidebarRight.openTab('browser', { params: { url } }) } }),
  }, OpenPreviewCard)), 'webdsh-preview.card')
}
