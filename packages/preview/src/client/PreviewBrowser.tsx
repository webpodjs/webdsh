/** Browser tab body: address bar, history, a sandboxed frame, and the pod's ports while empty. */
import { useEffect, useRef, useState } from 'react'
import type { ReactNode, SyntheticEvent } from 'react'
import {
  Button,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
  IconRefreshOutlineRegular,
  IconRightUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { parseLoopbackUrl, previewUrl } from '../address.ts'
import { EMPTY_HISTORY, back, current, forward, navigate, parseAddress, reload, type AddressFailure, type History } from './navigation.ts'
import { watchPorts, type PortEntry } from './ports.ts'
import type { PreviewNet } from './pod.ts'
import type {} from './locales.ts'
import css from './PreviewBrowser.module.css'

/** Iframe policy of the upstream Browser: no top navigation or downloads. */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox'

/** What the plugin gives each body. */
export interface PreviewBrowserInjected {
  readonly net: PreviewNet
  /** History of each tab, kept while the page lives so a remounted body shows the same page. */
  readonly histories: Map<string, History>
}

/** Body props assembled by the tab seat. */
export type PreviewBrowserProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<'webdshPreview'> & PreviewBrowserInjected

/** The URL the frame loads for an address: a loopback address through its port's preview. */
type FrameSource = { readonly state: 'none' } | { readonly state: 'resolving' } | { readonly state: 'ready'; readonly src: string } | { readonly state: 'failed'; readonly reason?: string }

function useFrameSource(net: PreviewNet, address: string | undefined, revision: number): FrameSource {
  const [source, setSource] = useState<FrameSource>({ state: 'none' })
  useEffect(() => {
    if (address === undefined) { setSource({ state: 'none' }); return }
    const target = parseLoopbackUrl(address)
    if (target === undefined) { setSource({ state: 'ready', src: address }); return }
    let live = true
    setSource({ state: 'resolving' })
    net.expose(target.port).then(
      (base) => { if (live) setSource({ state: 'ready', src: previewUrl(base, target.rest) }) },
      (refused: unknown) => { if (live) setSource({ state: 'failed', reason: refused instanceof Error ? refused.message : String(refused) }) },
    )
    return () => { live = false }
  }, [net, address, revision])
  return source
}

function usePorts(net: PreviewNet, enabled: boolean): readonly PortEntry[] {
  const [ports, setPorts] = useState<readonly PortEntry[]>([])
  useEffect(() => enabled ? watchPorts(net, setPorts) : undefined, [net, enabled])
  return ports
}

/** Render one Browser tab. */
export function PreviewBrowser(props: PreviewBrowserProps): ReactNode {
  const { net, histories, useTabInfo, t } = props
  const { tab } = useTabInfo()
  const [history, setHistoryState] = useState<History>(() => histories.get(tab.id) ?? EMPTY_HISTORY)
  const setHistory = (next: History): void => { histories.set(tab.id, next); setHistoryState(next) }
  const address = current(history)
  const [draft, setDraft] = useState(address ?? '')
  const [failure, setFailure] = useState<AddressFailure>()
  const source = useFrameSource(net, address, history.revision)
  const ports = usePorts(net, address === undefined)

  const go = (input: string): void => {
    const result = parseAddress(input, window.location.origin)
    if (!result.ok) { setFailure(result.reason); return }
    setFailure(undefined)
    setDraft(result.url)
    const next = navigate(histories.get(tab.id) ?? EMPTY_HISTORY, result.url)
    histories.set(tab.id, next)
    setHistoryState(next)
  }
  const step = (move: (h: History) => History): void => {
    const next = move(history)
    setHistory(next)
    setDraft(current(next) ?? '')
  }

  const opened = useRef(-1)
  useEffect(() => {
    const url = tab.navigation.params?.url
    if (url === undefined || opened.current === tab.navigation.revision) return
    opened.current = tab.navigation.revision
    go(url)
  }, [tab.navigation.revision])
  useEffect(() => tab.actions.bindCommands({ refresh: () => { step(reload) } }), [tab.actions, history])

  const submit = (event: SyntheticEvent): void => { event.preventDefault(); go(draft) }
  const external = source.state === 'ready' ? source.src : undefined

  return (
    <div className={css.root}>
      <form className={css.toolbar} onSubmit={submit}>
        <button type="button" className={css.tool} aria-label={t('back')} title={t('back')} disabled={history.index <= 0} onClick={() => { step(back) }}><IconChevronLeftOutlineRegular /></button>
        <button type="button" className={css.tool} aria-label={t('forward')} title={t('forward')} disabled={history.index >= history.entries.length - 1} onClick={() => { step(forward) }}><IconChevronRightOutlineRegular /></button>
        <button type="button" className={css.tool} aria-label={t('reload')} title={t('reload')} disabled={address === undefined} onClick={() => { step(reload) }}><IconRefreshOutlineRegular /></button>
        <input className={css.address} value={draft} aria-label={t('address.placeholder')} placeholder={t('address.placeholder')} spellCheck={false}
          onChange={(event) => { setDraft(event.currentTarget.value) }} />
        <button type="button" className={css.tool} aria-label={t('external')} title={t('external')} disabled={external === undefined}
          onClick={external === undefined ? undefined : () => { window.open(external, '_blank', 'noopener,noreferrer') }}><IconRightUpOutlineRegular size={14} /></button>
      </form>
      {failure !== undefined && <div className={css.failure} role="alert">{t(`error.${failure}`)}</div>}
      {source.state === 'failed' && <div className={css.failure} role="status" title={source.reason}>{t('load.failed')}</div>}
      <div className={css.content}>
        {source.state === 'ready' && <iframe key={`${history.revision}`} className={css.frame} src={source.src} title={address}
          sandbox={PREVIEW_SANDBOX} referrerPolicy="no-referrer" />}
        {source.state === 'resolving' && <div className={css.start}>{t('loading')}</div>}
        {address === undefined && <div className={css.start}>
          <p>{t('start')}</p>
          <p>{t('ports.title')}</p>
          {ports.length === 0 ? <p>{t('ports.empty')}</p> : <ul className={css.ports}>
            {ports.map(p => <li key={p.port} className={css.port}>
              <span className={css.portNumber}>{p.port}</span>
              <span className={css.portCommand} title={p.command}>{p.command ?? t(`ports.runner.${p.runner}`)}</span>
              <Button variant="outline" size="sm" onClick={() => { go(`http://localhost:${p.port}/`) }}>{t('ports.open')}</Button>
            </li>)}
          </ul>}
        </div>}
      </div>
    </div>
  )
}
