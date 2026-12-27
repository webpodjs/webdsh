/**
 * The `open_preview` call in the conversation. A result that arrives while the card is mounted
 * opens its address in a Browser tab; a result read back from the Session log only offers the button.
 */
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from './locales.ts'
import css from './PreviewBrowser.module.css'

/** What the plugin gives the card. */
export interface OpenPreviewCardInjected {
  /** Open an address in a Browser tab of the current Session. */
  readonly openPreview: (url: string) => void
}

/** Card props assembled by the tool-view seat. */
export type OpenPreviewCardProps = ToolCallViewProps & PropsLocale<'webdshPreview'> & OpenPreviewCardInjected

/** Result facts the Host tool records as presentation metadata. */
interface PreviewMeta {
  readonly url: string
  readonly statusCode: number
}

function readMeta(meta: unknown): PreviewMeta | undefined {
  if (typeof meta !== 'object' || meta === null) return undefined
  const { url, statusCode } = meta as Record<string, unknown>
  return typeof url === 'string' && typeof statusCode === 'number' && /^https?:\/\/localhost:\d+\//u.test(url)
    ? { url, statusCode } : undefined
}

/** Render one `open_preview` call. */
export function OpenPreviewCard(props: OpenPreviewCardProps): ReactNode {
  const { phase, openPreview, t } = props
  const meta = phase === 'result' && !props.block.isError ? readMeta(props.block.meta) : undefined
  const sawRunning = useRef(phase !== 'result')
  const opened = useRef(false)
  useEffect(() => {
    if (meta === undefined || !sawRunning.current || opened.current) return
    opened.current = true
    openPreview(meta.url)
  }, [meta?.url])
  return (
    <div className={css.card}>
      <span>{t('card.title')}</span>
      {meta !== undefined && <>
        <span className={css.portCommand} title={meta.url}>{meta.url}</span>
        <span>{t('card.status', { status: String(meta.statusCode) })}</span>
        <Button variant="outline" size="sm" onClick={() => { openPreview(meta.url) }}>{t('card.open')}</Button>
      </>}
    </div>
  )
}
