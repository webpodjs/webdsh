/** The page's pod, as the WebDSH page shares it with its Client plugins: the one place this package reaches it. */

/** A batch of changes under a watched directory (`pod.fs.watch`). */
export interface EditorFsEvent {
  readonly type: string
  readonly path: string
}

/** What the editor uses of the pod's files (`pod.fs`). */
export interface EditorFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  /** @returns the function that stops watching. */
  watch(path: string, listener: (events: EditorFsEvent[]) => void): Promise<() => void>
}

interface PodFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  watch(path: string, listener: (events: EditorFsEvent[]) => void): Promise<{ close(): Promise<void> }>
}

function pagePod(): Promise<{ readonly fs: PodFs }> {
  const shared = (globalThis as { __WEBDSH__?: { pod?: Promise<{ readonly fs: PodFs }> } }).__WEBDSH__
  return shared?.pod ?? Promise.reject(new Error('this page has no pod'))
}

/**
 * The pod's files, usable before the pod is up: calls wait for it.
 * @returns the files of the page's pod.
 */
export function pageFs(): EditorFs {
  const pod = pagePod()
  // A page without a pod fails each call; the shared promise itself is not a failure to report.
  pod.catch((_noPod: unknown) => {})
  return {
    readFile: async (path, encoding) => (await pod).fs.readFile(path, encoding),
    writeFile: async (path, data) => (await pod).fs.writeFile(path, data),
    watch: async (path, listener) => {
      const watcher = await (await pod).fs.watch(path, listener)
      return () => { void watcher.close().catch(() => {}) }
    },
  }
}
