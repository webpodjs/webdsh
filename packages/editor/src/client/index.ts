/**
 * Page plugin of the editor: a tab type of the right Sidebar that edits a file of the pod, and the opening of the
 * files the Host half's xdg-open is asked for (Settings, "Open settings file", among them) in it.
 */
import type { Context } from '@deepseek-ai/cordis'
import { closeTopModal } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import { OPEN_EVENT, type OpenEventDetail } from '../shared.ts'
import { createDirtyStore } from './dirty.ts'
import { fileName } from './document.ts'
import { EditorTab, type ColorScheme, type EditorContent } from './EditorTab.tsx'
import { EditorTitle } from './EditorTitle.tsx'
import { en, zh } from './locales.ts'
import { pageFs } from './page-pod.ts'

export { OPEN_EVENT } from '../shared.ts'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    /** The file an editor tab edits. */
    'webdsh-editor': EditorContent
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-editor'

/** Tab-type identity and keyed slot key. */
export const EDITOR_ID = '@webdsh/dsh-editor/text'
/** The tab kind: opened with `openContent` only (no address patterns), so DeepSeek Harness's previews keep theirs. */
export const EDITOR_KIND = 'webdsh-editor'

/** Required services. */
export const inject = ['slots', 'locale', 'layout', 'sidebarRight', 'sidebarRightTabs', 'contextMenus']

/** The Settings dialog (DeepSeek Harness's, a modal layer). */
const SETTINGS_DIALOG = '[data-shortcut-modal="settings"]'

/** How long an open waits for a Session to come on screen once Settings or a global panel gave way. */
const SESSION_WAIT_MS = 2000

/** The file of a content address (the key an editor tab is opened under is its path). */
export function pathOfAddress(address: string): string {
  try {
    return decodeURIComponent(address.slice(address.lastIndexOf('/') + 1))
  } catch {
    return address
  }
}

function colorSchemeStore(): ColorScheme & { set(scheme: 'light' | 'dark'): void } {
  let scheme: 'light' | 'dark' = 'light'
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => scheme,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set: (next) => {
      if (next === scheme) return
      scheme = next
      for (const listener of listeners) listener()
    },
  }
}

/** Register the tab type, its body and title, and open the files the Host asks for. */
export function apply(ctx: Context): void {
  const namespace = 'webdshEditor'
  const t = ctx.locale.bind(namespace)
  const fs = pageFs()
  const dirty = createDirtyStore()
  const colorScheme = colorSchemeStore()
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'webdsh-editor.copy')
  ctx.inject(['theme'], (scope) => {
    scope.effect(() => {
      colorScheme.set(scope.theme.getTheme().active.colorScheme)
      return scope.on('theme/change', (snapshot) => { colorScheme.set(snapshot.active.colorScheme) })
    }, 'webdsh-editor.color-scheme')
  })
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: EDITOR_ID,
    kind: EDITOR_KIND,
    multiple: true,
    priority: 'extension',
    title: address => fileName(pathOfAddress(address)),
  }), 'webdsh-editor.type')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: EDITOR_ID, locale: namespace,
    inject: () => ({ fs, dirty, colorScheme }),
  }, EditorTab)), 'webdsh-editor.body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab.title', key: EDITOR_ID,
    inject: () => ({ dirty }),
  }, EditorTitle)), 'webdsh-editor.title')

  const onScreen = (): Promise<unknown> => new Promise((resolve) => {
    const mounted = ctx.sidebarRight.mounted
    if (mounted.getSnapshot() !== undefined) { resolve(mounted.getSnapshot()); return }
    let stop = (): void => {}
    const timer = setTimeout(() => { stop(); resolve(undefined) }, SESSION_WAIT_MS)
    stop = mounted.subscribe(() => {
      if (mounted.getSnapshot() === undefined) return
      clearTimeout(timer)
      stop()
      resolve(mounted.getSnapshot())
    })
  })
  const open = async (path: string): Promise<void> => {
    // The Sidebar belongs to the Session on screen: the Settings dialog (where the settings file is opened from) and a
    // global panel give way to it first.
    if (document.querySelector(SETTINGS_DIALOG) !== null) closeTopModal(document)
    if (ctx.layout.panelInfo.getSnapshot().activePanelId !== null) ctx.layout.selectPanel(null)
    if (await onScreen() === undefined) {
      ctx.contextMenus.notify(t('open.noSession'))
      return
    }
    ctx.sidebarRight.openContent(EDITOR_KIND, { path }, { key: path })
  }
  ctx.effect(() => {
    const listener = (event: Event): void => {
      const path = (event as CustomEvent<Partial<OpenEventDetail> | undefined>).detail?.path
      if (typeof path === 'string') void open(path)
    }
    addEventListener(OPEN_EVENT, listener)
    return () => { removeEventListener(OPEN_EVENT, listener) }
  }, 'webdsh-editor.open')
}
