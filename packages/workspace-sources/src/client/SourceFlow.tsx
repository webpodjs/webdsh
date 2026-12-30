/**
 * The directory flows of the workspace surfaces. The new Session's (its workspace picker's Add workspace) first lists
 * the ways to add a workspace: Choose a folder of the pod (the in-app folder dialog), then each workspace source
 * (`webdsh.workspace.source`) that another package adds, such as a GitHub clone or an import. The others open the
 * folder dialog at once, as they do without this package.
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { IconFolderCloseRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-directory-picker-browse/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from './locales.ts'
import type { WorkspaceSourceOwnerProps, WorkspaceSourceRow } from './workspace-source.ts'
import css from './SourceFlow.module.css'

/** The built-in source: the in-app folder dialog. */
export const BROWSE_SOURCE = 'browse'

/** Props of a plain directory flow. */
export type BrowseFlowProps = PropsRuntime<'sidebar.workspaces.directoryFlow'> & PropsRenderFactories

/** A directory flow that is the in-app folder dialog. */
export function BrowseFlow({ open, busy, onPicked, onCancel, onError, renderFactorySlot }: BrowseFlowProps): ReactNode {
  return renderFactorySlot('directory.browser.web', { open, busy, onPicked, onCancel, onError }, { fallback: null })
}

/** Props of the new Session's directory flow. */
export type SourceFlowProps = PropsRuntime<'conversation.hero.workspace.directoryFlow'> & PropsRenderFactories
  & PropsRenderSlots<'webdsh.workspace.source'> & PropsLocale<'webdshWorkspaceSources'>

/** The list of ways to add a workspace, and the way chosen. */
export function SourceFlow(props: SourceFlowProps): ReactNode {
  const { open, busy, onPicked, onCancel, onError, renderFactorySlot, renderSlot, t } = props
  const [chosen, setChosen] = useState<string>()
  // Each opening starts at the list.
  useEffect(() => { if (!open) setChosen(undefined) }, [open])
  const listing = open && chosen === undefined
  let first = true
  const row = ({ source, icon, label, onChoose }: WorkspaceSourceRow): ReactNode => {
    const autofocus = first ? { 'data-modal-autofocus': '' } : {}
    first = false
    return (
      <li key={source}>
        <button type="button" className={css.row} disabled={busy} data-workspace-source={source} {...autofocus}
          onClick={() => { setChosen(source); onChoose?.() }}>
          <span className={css.icon}>{icon}</span>
          {label}
        </button>
      </li>
    )
  }
  const owner: WorkspaceSourceOwnerProps = {
    listing, chosen: open ? chosen : undefined, row, busy, onPicked, onCancel, onError,
  }
  return <>
    <Modal open={listing} onClose={onCancel} title={t('title')} closeLabel={t('close')}>
      <ul className={css.list}>
        {row({ source: BROWSE_SOURCE, icon: <IconFolderCloseRegular size={16} />, label: t('browse') })}
        {renderSlot('webdsh.workspace.source', owner)}
      </ul>
    </Modal>
    {/* (the sources stay mounted while their own interaction runs, with the list closed) */}
    {listing ? null : renderSlot('webdsh.workspace.source', owner)}
    {renderFactorySlot('directory.browser.web', { open: open && chosen === BROWSE_SOURCE, busy, onPicked, onCancel, onError }, { fallback: null })}
  </>
}
