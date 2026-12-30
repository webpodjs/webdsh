/**
 * The workspace sources of the new Session's workspace picker (`webdsh.workspace.source`): its Add workspace lists
 * them after its own Choose a folder, and the one chosen adds a workspace. A package that adds a source declares the
 * same slot (a copy of this file), so that it needs no import of this one.
 */
import type { ReactNode } from 'react'

/** One row of the sources' list. */
export interface WorkspaceSourceRow {
  /** The source's id: the list's `chosen` while its interaction runs. */
  readonly source: string
  readonly icon: ReactNode
  readonly label: string
  /** Runs in the row's click, after the source is chosen (a file picker needs the click's user activation). */
  readonly onChoose?: () => void
}

/** Owner share of a workspace source. */
export interface WorkspaceSourceOwnerProps {
  /** Whether the list shows: a source renders its rows then, with `row`. */
  readonly listing: boolean
  /** The source chosen, which runs its own interaction until it calls `onPicked`, `onCancel` or `onError`. */
  readonly chosen: string | undefined
  /** A row of the list, styled as the list's own. */
  readonly row: (row: WorkspaceSourceRow) => ReactNode
  /** True while the picker adds a picked folder: a source starts nothing meanwhile. */
  readonly busy: boolean
  /** A folder of the pod (absolute) to add as the workspace. */
  readonly onPicked: (path: string) => void
  readonly onCancel: () => void
  readonly onError: (message: string) => void
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** The sources of the new Session's Add workspace, after its own Choose a folder. */
    'webdsh.workspace.source': { kind: 'list'; scope: 'root'; owner: WorkspaceSourceOwnerProps }
  }
}
