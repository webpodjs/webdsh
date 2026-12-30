/**
 * The GitHub account card: who is signed in, the sign-in's code while GitHub waits for it, and the account's actions.
 * The Settings page shows it, and so does the repository dialog's sign-in step.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { Button, IconCopyOutlineRegular, Modal, StateDot, Tag, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import { CODE_LIFETIME_MS, plainText, type AccountModel, type AccountStore } from './account.ts'
import { GitHubMark } from './GitHubMark.tsx'
import type { WebdshGitHubKey } from './locales.ts'
import { pageSession, type PageGitHubSession } from './page.ts'
import css from './GitHubAccountCard.module.css'

/** Localized copy, with `{name}` parameters. */
export type Translate = (key: WebdshGitHubKey, params?: Record<string, string>) => string

/** What a card needs of the page. */
export interface AccountCardDeps {
  readonly account: AccountStore
  readonly resolveText: (text: LocalizedText) => string
  /** The time, for the code's count-down (Date.now). */
  readonly now?: () => number
}

/** Props of the card. */
export interface GitHubAccountCardProps extends AccountCardDeps {
  readonly t: Translate
  /** Without the card's own frame, inside a dialog. */
  readonly plain?: boolean
}

/** The minutes and seconds of a duration, as m:ss. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The account's model, and the session the page's vault has for it while it is signed in. */
export function useAccount(account: AccountStore): { readonly model: AccountModel; readonly codeShownAt?: number; readonly session?: PageGitHubSession } {
  const state = useSyncExternalStore(account.subscribe, account.getSnapshot, account.getSnapshot)
  const [session, setSession] = useState<PageGitHubSession>()
  const signedIn = state.model.kind === 'signed-in' || state.model.kind === 'rejected'
  const status = signedIn ? plainText(state.model.status) : ''
  useEffect(() => {
    if (!signedIn) {
      setSession(undefined)
      return
    }
    let live = true
    void pageSession().then((s) => { if (live) setSession(s) }, () => {})
    return () => { live = false }
  }, [signedIn, status])
  return { ...state, ...session === undefined ? {} : { session } }
}

function Avatar({ session }: { readonly session: PageGitHubSession | undefined }): ReactNode {
  const [failed, setFailed] = useState(false)
  const id = session?.account.id
  useEffect(() => { setFailed(false) }, [id])
  return (
    <span className={css.avatar}>
      {id === undefined || failed
        ? <GitHubMark size={20} />
        // (crossOrigin: the page requires CORS or CORP of what it embeds; GitHub's avatars answer CORS)
        : <img src={`https://avatars.githubusercontent.com/u/${encodeURIComponent(id)}?s=72`} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" onError={() => { setFailed(true) }} />}
    </span>
  )
}

/** The account card. */
export function GitHubAccountCard({ account, resolveText, t, plain = false, now = Date.now }: GitHubAccountCardProps): ReactNode {
  const { model, codeShownAt, session } = useAccount(account)
  const [confirm, setConfirm] = useState(false)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const [clock, setClock] = useState(now)
  const waiting = model.kind === 'waiting'
  useEffect(() => {
    if (!waiting) return
    setClock(now())
    const timer = setInterval(() => { setClock(now()) }, 1000)
    return () => { clearInterval(timer) }
  }, [waiting, now])
  useEffect(() => { setCopied(false) }, [waiting && model.code])

  const run = (action: () => Promise<void>): void => {
    setFailed(false)
    action().catch(() => { setFailed(true) })
  }
  const signIn = (): void => { run(() => account.start('connect')) }
  const cancel = (): void => { run(() => account.cancel()) }

  let name = 'GitHub'
  let status: ReactNode
  let badge: ReactNode = null
  let body: ReactNode = null
  let buttons: ReactNode = null
  let failure: LocalizedText | undefined
  switch (model.kind) {
    case 'unavailable':
      status = t('account.unavailable')
      break
    case 'checking':
      status = <><StateDot state="ongoing" size={12} />{t('account.checking')}</>
      break
    case 'signed-out':
      status = t('account.signedOut')
      failure = model.failure
      buttons = <Button variant="primary" size="sm" onClick={signIn}>{t('action.signIn')}</Button>
      break
    case 'busy':
      status = <><StateDot state="ongoing" size={12} />{resolveText(model.status)}</>
      badge = <Tag tone="info">{t('badge.connecting')}</Tag>
      if (model.cancellable) buttons = <Button variant="ghost" size="sm" onClick={cancel}>{t('action.cancel')}</Button>
      break
    case 'waiting': {
      const left = (codeShownAt ?? clock) + CODE_LIFETIME_MS - clock
      const { code, url } = model
      const open = (): void => {
        // (the clipboard first, while this document still has the focus the new tab takes)
        const copying = writeClipboard(code)
        window.open(url, '_blank', 'noopener,noreferrer')
        void copying.then(setCopied)
      }
      status = t('code.label')
      badge = <Tag tone="info">{t('badge.connecting')}</Tag>
      body = (
        <div className={css.code}>
          <span className={css.codeValue} aria-label={t('code.label')}>{code}</span>
          <span className={css.codeMeta}>
            <Button size="sm" variant="ghost" icon={<IconCopyOutlineRegular size={14} />} onClick={() => { void writeClipboard(code).then(setCopied) }}>
              {copied ? t('action.copied') : t('action.copy')}
            </Button>
            <span>{left > 0 ? t('code.expires', { time: countdown(left) }) : t('code.expired')}</span>
          </span>
        </div>
      )
      buttons = <>
        <Button variant="primary" size="sm" onClick={open}>{t('action.copyOpen')}</Button>
        <Button variant="ghost" size="sm" onClick={cancel}>{t('action.cancel')}</Button>
      </>
      break
    }
    case 'signed-in':
      name = session?.account.label ?? name
      status = resolveText(model.status)
      failure = model.failure
      badge = <Tag tone="success">{t('badge.signedIn')}</Tag>
      buttons = <>
        <Button variant="outline" size="sm" onClick={signIn}>{t('action.switch')}</Button>
        <Button variant="ghost" size="sm" onClick={() => { setConfirm(true) }}>{t('action.signOut')}</Button>
      </>
      break
    case 'rejected':
      name = session?.account.label ?? name
      status = resolveText(model.status)
      failure = model.failure
      badge = <Tag tone="warning">{t('badge.rejected')}</Tag>
      buttons = <>
        <Button variant="primary" size="sm" onClick={signIn}>{t('action.reconnect')}</Button>
        <Button variant="ghost" size="sm" onClick={() => { run(() => account.start('disconnect')) }}>{t('action.signOut')}</Button>
      </>
      break
  }

  return (
    <div className={plain ? `${css.card} ${css.plain}` : css.card} data-account-state={model.kind}>
      <div className={css.head}>
        <Avatar session={model.kind === 'signed-in' || model.kind === 'rejected' ? session : undefined} />
        <span className={css.identity}>
          <span className={css.name}>{name}</span>
          <span className={css.status}>{status}</span>
        </span>
        {badge}
      </div>
      {body}
      {failure === undefined ? null : <p className={css.failure} role="alert">{resolveText(failure)}</p>}
      {failed ? <p className={css.failure} role="alert">{t('account.unavailable')}</p> : null}
      {buttons === null ? null : <div className={css.actions}>{buttons}</div>}
      <Modal open={confirm} onClose={() => { setConfirm(false) }} title={t('signOut.title')} description={t('signOut.body')}
        closeLabel={t('action.cancel')}
        footer={<div className={css.confirmActions}>
          <Button variant="ghost" onClick={() => { setConfirm(false) }}>{t('action.cancel')}</Button>
          <Button variant="primary" onClick={() => { setConfirm(false); run(() => account.start('disconnect')) }}>{t('action.signOut')}</Button>
        </div>} />
    </div>
  )
}
