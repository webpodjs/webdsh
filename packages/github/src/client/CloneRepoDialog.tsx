/**
 * The repository dialog: signs in first where no account is signed in, then lists the account's repositories (or
 * takes an address), clones the one picked into a new folder of `/workspace`, and hands that folder to its owner,
 * which adds it as a workspace.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, IconSearchOutlineRegular, Input, Modal, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import { GitHubAccountCard, useAccount, type AccountCardDeps, type Translate } from './GitHubAccountCard.tsx'
import { pagePod, pageSession } from './page.ts'
import {
  cloneRepository, filterRepos, freeFolder, listRepos, parseRepoInput, type GitHubRepo, type RepoTarget,
} from './repos.ts'
import css from './CloneRepoDialog.module.css'

/** Props of the dialog. */
export interface CloneRepoDialogProps extends AccountCardDeps {
  readonly open: boolean
  readonly t: Translate
  /** The owner adds a workspace meanwhile: the dialog starts no clone. */
  readonly busy?: boolean
  readonly onClose: () => void
  /** The repository is in `folder`; the dialog closes once this settles. */
  readonly onCloned: (folder: string) => unknown
}

type Repos =
  | { readonly kind: 'loading' }
  | { readonly kind: 'loaded'; readonly repos: readonly GitHubRepo[] }
  | { readonly kind: 'failed'; readonly reason: string }

type Step =
  | { readonly kind: 'pick' }
  | { readonly kind: 'cloning'; readonly label: string; readonly line: string; readonly abort: AbortController }
  | { readonly kind: 'failed'; readonly label: string; readonly reason: string }

const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** The repository dialog. */
export function CloneRepoDialog(props: CloneRepoDialogProps): ReactNode {
  const { open, t, busy = false, onClose, onCloned, account, resolveText } = props
  const { model } = useAccount(account)
  const signedIn = model.kind === 'signed-in'
  const [query, setQuery] = useState('')
  const [repos, setRepos] = useState<Repos>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [step, setStep] = useState<Step>({ kind: 'pick' })
  const stepRef = useRef(step)
  stepRef.current = step

  // A new list for each opening of the dialog with an account, and for each Try again.
  useEffect(() => {
    if (!open || !signedIn) return
    const abort = new AbortController()
    setRepos({ kind: 'loading' })
    void (async () => {
      const session = await pageSession()
      if (session === undefined) throw new Error(t('account.unavailable'))
      return await listRepos(session.accessToken, abort.signal)
    })().then(
      (list) => { if (!abort.signal.aborted) setRepos({ kind: 'loaded', repos: list }) },
      (error: unknown) => { if (!abort.signal.aborted) setRepos({ kind: 'failed', reason: reason(error) }) },
    )
    return () => { abort.abort() }
  }, [open, signedIn, attempt])

  // Closed: what it showed goes, and a clone that runs stops.
  useEffect(() => {
    if (open) return
    const current = stepRef.current
    if (current.kind === 'cloning') current.abort.abort()
    setStep({ kind: 'pick' })
    setQuery('')
  }, [open])

  const typed = useMemo(() => parseRepoInput(query), [query])
  const matches = repos.kind === 'loaded' ? filterRepos(repos.repos, typed === undefined ? query : '') : []
  const listed = typed === undefined ? matches : (repos.kind === 'loaded' ? repos.repos : []).filter(repo => repo.cloneUrl.replace(/\.git$/u, '').toLowerCase() === typed.url.replace(/\.git$/u, '').toLowerCase())

  const clone = (target: RepoTarget): void => {
    if (busy || step.kind === 'cloning') return
    const abort = new AbortController()
    setStep({ kind: 'cloning', label: target.label, line: '', abort })
    void (async () => {
      const pod = await pagePod()
      const folder = await freeFolder(pod, target.name)
      await cloneRepository(pod, target.url, folder, {
        signal: abort.signal,
        progress: (line) => { setStep(s => s.kind === 'cloning' && s.abort === abort ? { ...s, line } : s) },
      })
      return folder
    })().then(
      async (folder) => {
        if (abort.signal.aborted) return
        await onCloned(folder)
      },
      (error: unknown) => {
        if (abort.signal.aborted) {
          setStep(s => s.kind === 'cloning' && s.abort === abort ? { kind: 'pick' } : s)
          return
        }
        setStep({ kind: 'failed', label: target.label, reason: reason(error) })
      },
    )
  }
  const pickRepo = (repo: GitHubRepo): void => { clone({ url: repo.cloneUrl, name: repo.name, label: repo.fullName }) }

  let body: ReactNode
  let footer: ReactNode
  if (!signedIn) {
    body = <GitHubAccountCard account={account} resolveText={resolveText} t={t} plain />
    footer = <Button variant="ghost" onClick={onClose}>{t('action.cancel')}</Button>
  } else if (step.kind === 'cloning') {
    body = (
      <div className={css.progress} role="status">
        <span className={css.progressHead}><StateDot state="ongoing" size={14} />{t('repo.cloning', { name: step.label })}</span>
        <span className={css.progressLine}>{step.line}</span>
      </div>
    )
    footer = <Button variant="ghost" onClick={() => { step.abort.abort() }}>{t('action.cancel')}</Button>
  } else if (step.kind === 'failed') {
    body = <p className={css.failure} role="alert">{t('repo.cloneFailed', { reason: step.reason })}</p>
    footer = <>
      <Button variant="ghost" onClick={onClose}>{t('repo.close')}</Button>
      <Button variant="primary" onClick={() => { setStep({ kind: 'pick' }) }}>{t('repo.back')}</Button>
    </>
  } else {
    body = <>
      <Input className={css.search} icon={<IconSearchOutlineRegular size={16} />} value={query} placeholder={t('repo.search')}
        aria-label={t('repo.search')} data-modal-autofocus="" spellCheck={false} autoComplete="off"
        onChange={(event) => { setQuery(event.target.value) }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          if (typed !== undefined) clone(typed)
          else if (matches.length === 1) pickRepo(matches[0]!)
        }} />
      <ul className={css.list} aria-label={t('repo.title')}>
        {typed === undefined || listed.length > 0 ? null : (
          <li><button type="button" className={css.repo} disabled={busy} onClick={() => { clone(typed) }}>
            <span className={css.repoHead}><span className={css.repoName}>{t('repo.cloneUrl', { name: typed.label })}</span></span>
          </button></li>
        )}
        {listed.map(repo => (
          <li key={repo.fullName}>
            <button type="button" className={css.repo} disabled={busy} onClick={() => { pickRepo(repo) }}>
              <span className={css.repoHead}>
                <span className={css.repoName}>{repo.fullName}</span>
                {repo.private ? <Tag tone="neutral">{t('repo.private')}</Tag> : null}
              </span>
              {repo.description === undefined ? null : <span className={css.repoDesc}>{repo.description}</span>}
            </button>
          </li>
        ))}
      </ul>
      {repos.kind === 'loading' ? <p className={css.note} role="status"><StateDot state="ongoing" size={12} />{t('repo.loading')}</p> : null}
      {repos.kind === 'failed'
        ? <p className={css.note} role="alert">{t('repo.loadFailed', { reason: repos.reason })}
          <Button size="sm" variant="ghost" onClick={() => { setAttempt(n => n + 1) }}>{t('repo.retry')}</Button></p>
        : null}
      {repos.kind === 'loaded' && typed === undefined && matches.length === 0 ? <p className={css.note}>{t('repo.empty')}</p> : null}
    </>
    footer = <Button variant="ghost" onClick={onClose}>{t('action.cancel')}</Button>
  }

  return (
    <Modal open={open} onClose={() => { if (step.kind === 'cloning') step.abort.abort(); onClose() }}
      title={signedIn ? t('repo.title') : t('repo.signInTitle')} closeLabel={t('repo.close')} className={css.dialog}
      footer={<div className={css.footer}>{footer}</div>}>
      <div className={css.body}>{body}</div>
    </Modal>
  )
}
