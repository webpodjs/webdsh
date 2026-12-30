/** Which editor tabs have unsaved changes: the tab body writes it, its chip title reads it. */

/** A tab id → unsaved, with subscriptions. */
export interface DirtyStore {
  get(tabId: string): boolean
  set(tabId: string, dirty: boolean): void
  subscribe(listener: () => void): () => void
}

/** @returns an empty store. */
export function createDirtyStore(): DirtyStore {
  const dirty = new Set<string>()
  const listeners = new Set<() => void>()
  return {
    get: tabId => dirty.has(tabId),
    set: (tabId, value) => {
      if (dirty.has(tabId) === value) return
      if (value) dirty.add(tabId)
      else dirty.delete(tabId)
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
