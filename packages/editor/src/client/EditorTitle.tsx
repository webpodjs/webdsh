/** The editor tab's chip title: the file's type and name, and a dot while it has unsaved changes. */
import { useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { FileTypeIcon, classifyFileType } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { DirtyStore } from './dirty.ts'
import css from './EditorTab.module.css'

/** Title props: the tab information hook and the unsaved state. */
export type EditorTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & { readonly dirty: DirtyStore }

/** Render one editor tab's title. */
export function EditorTitle({ useTabInfo, dirty }: EditorTitleProps): ReactNode {
  const { tab } = useTabInfo()
  const unsaved = useSyncExternalStore(dirty.subscribe, () => dirty.get(tab.id))
  return (
    <>
      <FileTypeIcon kind={classifyFileType(tab.title)} size={16} className={css.titleIcon} />
      {tab.title}
      {unsaved && <span className={css.unsaved} aria-hidden="true">●</span>}
    </>
  )
}
