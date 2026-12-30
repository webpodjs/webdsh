/** The editor tab's body: a file of the pod, its path, Save and Reload. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { Button, IconRefreshOutlineRegular, PathLabel } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { DirtyStore } from './dirty.ts'
import { directoryOf, firstProblem, languageOf, type DocumentProblem } from './document.ts'
import { createEditor, type Editor } from './editor.ts'
import type { EditorFs } from './page-pod.ts'
import type {} from './locales.ts'
import css from './EditorTab.module.css'

/** The page's colour scheme. */
export interface ColorScheme {
  getSnapshot(): 'light' | 'dark'
  subscribe(listener: () => void): () => void
}

/** What the plugin gives each body. */
export interface EditorInjected {
  readonly fs: EditorFs
  readonly dirty: DirtyStore
  readonly colorScheme: ColorScheme
}

/** Body props assembled by the tab seat. */
export type EditorTabProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<'webdshEditor'> & EditorInjected

/** The content an editor tab is opened with. */
export interface EditorContent {
  readonly path: string
}

/** @returns the path an editor tab was opened with. */
export function pathOf(params: unknown): string | undefined {
  const path = (params as Partial<EditorContent> | undefined)?.path
  return typeof path === 'string' && path.startsWith('/') ? path : undefined
}

type Status =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved' }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'problem'; readonly problem: DocumentProblem }

const SAVED_SHOWN_MS = 2000

/** Render one editor tab. */
export function EditorTab(props: EditorTabProps): ReactNode {
  const { useTabInfo, t, fs, dirty, colorScheme } = props
  const { tab } = useTabInfo()
  const path = pathOf(tab.navigation.params)
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<Editor | undefined>(undefined)
  /** The file's text as last read or written. */
  const onDisk = useRef('')
  const [load, setLoad] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [isDirty, setDirtyState] = useState(false)
  const dirtyNow = useRef(false)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [outside, setOutside] = useState(false)
  const dark = useSyncExternalStore(colorScheme.subscribe, colorScheme.getSnapshot) === 'dark'
  const darkNow = useRef(dark)
  darkNow.current = dark

  const markDirty = (value: boolean): void => {
    dirtyNow.current = value
    setDirtyState(value)
    dirty.set(tab.id, value)
  }

  const save = async (force: boolean): Promise<void> => {
    const current = editor.current
    if (current === undefined || path === undefined) return
    const text = current.text()
    if (!force) {
      const problem = firstProblem(languageOf(path), text)
      if (problem !== undefined) { setStatus({ kind: 'problem', problem }); return }
    }
    setStatus({ kind: 'saving' })
    try {
      await fs.writeFile(path, text)
    } catch (error) {
      setStatus({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) })
      return
    }
    onDisk.current = text
    markDirty(current.text() !== text)
    setOutside(false)
    setStatus({ kind: 'saved' })
  }
  const saveNow = useRef(save)
  saveNow.current = save

  const reload = async (): Promise<void> => {
    if (path === undefined) return
    try {
      const text = await fs.readFile(path, 'utf8')
      onDisk.current = text
      editor.current?.replace(text)
      markDirty(false)
      setOutside(false)
      setStatus({ kind: 'idle' })
    } catch {
      setLoad('failed')
    }
  }
  const reloadNow = useRef(reload)
  reloadNow.current = reload

  // (by path only: opening the same file again reveals the tab, and keeps what is being edited)
  useEffect(() => {
    if (path === undefined) { setLoad('failed'); return }
    let live = true
    setLoad('loading')
    fs.readFile(path, 'utf8').then((text) => {
      if (!live || host.current === null) return
      onDisk.current = text
      editor.current = createEditor(host.current, { text, language: languageOf(path), dark: darkNow.current, label: path }, {
        changed: (now) => { markDirty(now !== onDisk.current) },
        save: () => { void saveNow.current(false) },
      })
      setLoad('ready')
    }, () => { if (live) setLoad('failed') })
    return () => {
      live = false
      editor.current?.destroy()
      editor.current = undefined
      dirty.set(tab.id, false)
    }
  }, [path])

  useEffect(() => { editor.current?.setDark(dark) }, [dark])

  // A change of the file by something else (the agent, a terminal): taken in while nothing is unsaved, else said.
  useEffect(() => {
    if (path === undefined || load !== 'ready') return
    const dir = directoryOf(path)
    let stop: (() => void) | undefined
    let live = true
    const check = (): void => {
      fs.readFile(path, 'utf8').then((text) => {
        if (!live || text === onDisk.current) return
        if (dirtyNow.current) { setOutside(true); return }
        onDisk.current = text
        editor.current?.replace(text)
      }, () => {})
    }
    fs.watch(dir, (events) => {
      if (events.some(e => e.type === 'overflow' || e.path === path || (dir === '/' ? '' : dir) + '/' + e.path === path)) check()
    }).then((s) => { if (live) stop = s; else s() }, () => {})
    return () => { live = false; stop?.() }
  }, [path, load])

  useEffect(() => tab.actions.bindCommands({ refresh: () => { void reloadNow.current() } }), [tab.actions])

  useEffect(() => {
    if (status.kind !== 'saved') return
    const timer = setTimeout(() => { setStatus({ kind: 'idle' }) }, SAVED_SHOWN_MS)
    return () => { clearTimeout(timer) }
  }, [status])

  const saving = status.kind === 'saving'
  return (
    <div className={css.root}>
      <div className={css.toolbar}>
        {path !== undefined && <PathLabel path={path} className={css.path} />}
        {(saving || status.kind === 'saved') && <span className={css.status} role="status">{t(saving ? 'saving' : 'saved')}</span>}
        <Button variant="ghost" size="sm" aria-label={t('reload')} title={t('reload')} disabled={load !== 'ready'} onClick={() => { void reload() }}>
          <IconRefreshOutlineRegular />
        </Button>
        <Button variant="primary" size="sm" disabled={load !== 'ready' || !isDirty || saving} onClick={() => { void save(false) }}>{t('save')}</Button>
      </div>
      {outside && <div className={css.notice} role="status">
        <span>{t('changed.outside')}</span>
        <Button variant="outline" size="sm" onClick={() => { void reload() }}>{t('reload')}</Button>
      </div>}
      {status.kind === 'problem' && <div className={css.notice} role="alert">
        <span>{t('yaml.invalid', { line: String(status.problem.line), message: status.problem.message })}</span>
        <Button variant="outline" size="sm" onClick={() => { void save(true) }}>{t('yaml.saveAnyway')}</Button>
      </div>}
      {status.kind === 'failed' && <div className={css.notice} role="alert"><span>{t('save.failed', { reason: status.reason })}</span></div>}
      <div ref={host} className={css.editor} hidden={load !== 'ready'} />
      {load === 'loading' && <div className={css.start}>{t('loading')}</div>}
      {load === 'failed' && <div className={css.start}>{t('load.failed')}</div>}
    </div>
  )
}
