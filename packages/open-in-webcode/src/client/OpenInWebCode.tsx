/** Session header action: open the Session folder in WebCode, on the page's pod or as a copy. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { Project } from '@webpodjs/webcode-sdk'
import { copyFolder, originRepository, type CopyFs } from './collect.ts'
import type {} from './locales.ts'

/** Where copies open. */
export const WEBCODE_ORIGIN = 'https://code.webpod.top'
/**
 * How long a copy may take and still open in the same click: browsers open a tab only shortly
 * after a user's gesture. A slower copy waits for a second click.
 */
export const GESTURE_WINDOW_MS = 4000

/** What the plugin gives the action. */
export interface OpenInWebCodeInjected {
  readonly fs: CopyFs
  readonly openProject: (project: Project) => Promise<void>
  /**
   * Whether WebCode's tabs reach this page (Chromium, whose page is isolated without COOP): the files or the pod can go
   * to them. Elsewhere only a repository opens.
   */
  readonly canHandOffFiles: boolean
  /** Whether the page's pod can be shared with WebCode (WebPod 0.8.0). */
  readonly canShare: () => boolean
  /** Opens the folder in WebCode on the page's pod; resolves once WebCode has attached to it. */
  readonly openOnPod: (folder: string) => Promise<void>
  readonly now: () => number
}

/** Action props assembled by the header seat. */
export type OpenInWebCodeProps = PropsRuntime<'conversation.session.header.utilities'> & PropsLocale<'webdshWebcode'> & OpenInWebCodeInjected

type State =
  | { readonly phase: 'idle' }
  | { readonly phase: 'preparing' }
  | { readonly phase: 'ready'; readonly project: Project }
  | { readonly phase: 'done'; readonly skipped: number }
  | { readonly phase: 'failed'; readonly reason: string }

const folderName = (path: string): string => path.replace(/\/+$/u, '').split('/').pop() || 'workspace'

async function readRepository(fs: CopyFs, cwd: string): Promise<string | undefined> {
  try {
    return originRepository(new TextDecoder().decode(await fs.readFile(`${cwd.replace(/\/+$/u, '')}/.git/config`)))
  } catch (_noRepository) {
    // A folder without .git/config has no repository to clone.
    return undefined
  }
}

/** Render the action for the Session's folder. */
export function OpenInWebCode(props: OpenInWebCodeProps): ReactNode {
  const { sessionId, useSessions, fs, openProject, canHandOffFiles, canShare, openOnPod, now, t } = props
  const cwd = useSessions((state: SessionListState) => state.byId[sessionId]?.cwd)
  const [state, setState] = useState<State>({ phase: 'idle' })
  // Why WebCode could not open on the pod: the action opens a copy from then on.
  const [shareFailed, setShareFailed] = useState<string>()
  if (!cwd) return null

  const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)
  const fail = (error: unknown): void => { setState({ phase: 'failed', reason: reason(error) }) }
  const shares = canHandOffFiles && canShare() && shareFailed === undefined
  const run = async (): Promise<void> => {
    if (shares) {
      try {
        await openOnPod(cwd)
        setState({ phase: 'idle' })
      } catch (error) {
        setShareFailed(reason(error))
        setState({ phase: 'idle' })
      }
      return
    }
    if (state.phase === 'ready') {
      await openProject(state.project)
      setState({ phase: 'idle' })
      return
    }
    if (!canHandOffFiles) {
      const repo = await readRepository(fs, cwd)
      if (repo === undefined) { setState({ phase: 'failed', reason: t('unavailable') }); return }
      await openProject({ repo })
      setState({ phase: 'idle' })
      return
    }
    const started = now()
    setState({ phase: 'preparing' })
    const copy = await copyFolder(fs, cwd)
    const project: Project = { files: copy.files, name: folderName(cwd) }
    if (now() - started > GESTURE_WINDOW_MS) { setState({ phase: 'ready', project }); return }
    await openProject(project)
    setState({ phase: 'done', skipped: copy.skipped })
  }

  const title = state.phase === 'preparing' ? t('preparing')
    : state.phase === 'ready' ? t('ready')
      : state.phase === 'failed' ? t('failed', { reason: state.reason })
        : state.phase === 'done' && state.skipped > 0 ? t('truncated', { count: String(state.skipped) })
          : shares ? t('shared.hint')
            : shareFailed !== undefined && state.phase === 'idle' ? t('shared.failed', { reason: shareFailed })
              : t(canHandOffFiles ? 'open.hint' : 'open.repo')
  return (
    <Button variant="toolbar" size="sm" title={title} aria-label={title} disabled={state.phase === 'preparing'}
      onClick={() => { run().catch(fail) }}>
      {t(shares ? 'shared' : 'open')}
    </Button>
  )
}
