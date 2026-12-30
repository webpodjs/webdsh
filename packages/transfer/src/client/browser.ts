/** The browser's file pickers and downloads. */

/** Whether this is iOS or iPadOS (an iPad says it is a Mac, but has touch points). */
export function isIOS(): boolean {
  return /iPad|iPhone|iPod/u.test(navigator.userAgent) || (/Macintosh/u.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

/**
 * Whether the browser can pick a folder (`<input webkitdirectory>`): desktop browsers. iOS, iPadOS and Android pick
 * files only; there a folder goes as a ZIP file.
 */
export function canPickFolder(): boolean {
  if (typeof HTMLInputElement === 'undefined' || !('webkitdirectory' in HTMLInputElement.prototype)) return false
  const mobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile
  return !isIOS() && mobile !== true && !/Android/u.test(navigator.userAgent)
}

/** The input of the last pick, and its answer while it has none: the next pick removes the one and ends the other. */
let last: { readonly input: HTMLInputElement; readonly resolve: (files: File[]) => void } | undefined

/**
 * Open the browser's file picker. Call it from a click (or a menu selection) before anything else is awaited:
 * browsers open a picker only during a user's gesture.
 *
 * A pick that is cancelled answers no files at the picker's `cancel` event, or where the browser fires none, at the next
 * pick: nothing but the new Session's Add workspace, which then offers Cancel, waits for the answer meanwhile, as a
 * transfer starts only once it has files. The input stays in the document until then too (empty once its files are
 * read): Firefox's automation reads it again after its `change` event.
 * @param options - `directory` picks a folder (its files, each with its `webkitRelativePath`), `accept` the types.
 * @returns the picked files, none when the picker was cancelled.
 */
export function pickFiles(options: { readonly directory?: boolean; readonly accept?: string; readonly multiple?: boolean } = {}): Promise<File[]> {
  last?.input.remove()
  last?.resolve([])
  const input = document.createElement('input')
  input.type = 'file'
  if (options.multiple !== false) input.multiple = true
  if (options.accept !== undefined) input.accept = options.accept
  if (options.directory === true) input.webkitdirectory = true
  input.style.display = 'none'
  // In the document: Safari opens the picker of a detached input only at times.
  document.body.append(input)
  return new Promise<File[]>((resolve) => {
    last = { input, resolve }
    input.addEventListener('change', () => {
      const files = [...input.files ?? []]
      input.value = ''
      resolve(files)
    }, { once: true })
    input.addEventListener('cancel', () => { resolve([]) }, { once: true })
    input.click()
  })
}

/** How a save ended. `ready`: the file is made, and `deliver` hands it to the browser at the next gesture. */
export type SaveResult =
  | { readonly status: 'saved' | 'requested' | 'cancelled' }
  | { readonly status: 'ready'; readonly deliver: () => void }

/**
 * How long a file may take to make and still download from the click that asked for it, on iOS: WebKit there drops a
 * download that does not follow a user's gesture closely. A slower one waits for another tap.
 */
export const GESTURE_WINDOW_MS = 4000

interface SaveFilePicker {
  showSaveFilePicker?: (options: { suggestedName: string; types?: { description?: string; accept: Record<string, string[]> }[] }) => Promise<{
    createWritable(): Promise<WritableStream<Uint8Array>>
  }>
}

/**
 * Save a stream as a file of the user's. Where the browser has a save dialog that writes a stream (Chromium's File
 * System Access), the stream goes to the chosen file as it is read, whatever its size. Elsewhere it is read into a Blob
 * (the browser keeps a large one on disk where it can) and downloaded. Call it from a click before anything else is
 * awaited: the dialog opens only during a user's gesture.
 * @param name - the suggested file name.
 * @param type - its MIME type.
 * @param produce - makes the stream, once the destination is chosen.
 * @param now - the clock (milliseconds).
 * @returns how it ended.
 */
export async function saveStream(name: string, type: string, produce: () => ReadableStream<Uint8Array>, now: () => number = () => performance.now()): Promise<SaveResult> {
  const started = now()
  const picker = (window as Window & SaveFilePicker).showSaveFilePicker
  if (picker !== undefined) {
    const extension = /\.[^./]+$/u.exec(name)?.[0]
    // Asked at once, while the click's activation holds.
    const chosen = picker.call(window, { suggestedName: name, ...(extension === undefined ? {} : { types: [{ accept: { [type]: [extension] } }] }) })
    let handle: Awaited<typeof chosen> | undefined
    try {
      handle = await chosen
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return { status: 'cancelled' }
      // No dialog after all (no activation left, a policy): the download below.
    }
    if (handle !== undefined) {
      await produce().pipeTo(await handle.createWritable())
      return { status: 'saved' }
    }
  }
  const blob = await new Response(produce(), { headers: { 'content-type': type } }).blob()
  const deliver = (): void => { download(blob, name) }
  if (isIOS() && now() - started > GESTURE_WINDOW_MS) return { status: 'ready', deliver }
  deliver()
  return { status: 'requested' }
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.append(a)
  a.click()
  a.remove()
  // Not at once: Safari reads the URL after the click returns, and iOS once the user confirms the download.
  setTimeout(() => { URL.revokeObjectURL(url) }, 5 * 60_000)
}
