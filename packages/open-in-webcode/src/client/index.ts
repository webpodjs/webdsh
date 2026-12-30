/**
 * Page plugin: "Open in WebCode" for a Session's folder. Where the page's pod can be shared (WebPod 0.8.0) and
 * WebCode's tab reaches this page (Chromium), WebCode opens the folder on that pod: the same files. Otherwise it opens a
 * copy: Chromium hands the files to WebCode's handoff page; other browsers, which cannot hand files to a tab of
 * WebCode, clone the folder's origin repository there instead.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { open, openOnPod } from '@webpodjs/webcode-sdk'
import { en, zh } from './locales.ts'
import { OpenInWebCode, WEBCODE_ORIGIN } from './OpenInWebCode.tsx'
import { pageFs, pageGitHubSession, shareablePod } from './page-pod.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-open-in-webcode'

/** Required services. */
export const inject = ['slots', 'locale', 'sessions']

/**
 * @returns whether this page keeps its opener for WebCode's tab: Chromium 137+ on desktop, where the site isolates it
 * by Document-Isolation-Policy instead of COOP (deploy/src/worker.js); other browsers' page has COOP.
 */
function canHandOff(): boolean {
  const data = (navigator as Navigator & { userAgentData?: { brands?: { brand: string, version: string }[], mobile?: boolean } }).userAgentData
  const chromium = data?.brands?.find(b => b.brand === 'Chromium')
  return !!chromium && !data?.mobile && Number(chromium.version) >= 137
}

/** Register the action in the Session header. */
export function apply(ctx: Context): void {
  const namespace = 'webdshWebcode'
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-webcode.copy')
  const pod = shareablePod()
  // The pod is up before the Host, so before any Session's header renders.
  let shareable = false
  void pod.then((p) => { shareable = p !== undefined })
  const injected = {
    fs: pageFs(),
    openProject: (project: Parameters<typeof open>[0]) => open(project, { origin: WEBCODE_ORIGIN }),
    canHandOffFiles: canHandOff(),
    canShare: () => shareable,
    openOnPod: async (folder: string) => {
      const p = await pod
      if (p === undefined) throw new Error('this page cannot share its pod')
      // The GitHub account goes to WebCode's origin only, which keeps it in that tab's memory. On WebCode's own origin
      // (`shared`, which takes this page's origin as its deployment lists it): the user's own WebCode, its settings
      // and extensions, as before WebCode 0.7.0's sites' partitions.
      await openOnPod({ folder }, p, { origin: WEBCODE_ORIGIN, github: pageGitHubSession, partition: 'shared' })
    },
    now: () => performance.now(),
  }
  ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities', id: 'webdsh-webcode', order: -9, locale: namespace,
    inject: () => injected,
  }, OpenInWebCode)), 'webdsh-webcode.action')
}
