/** The page's pod, as the WebDSH page shares it with its Client plugins: the one place this package reaches it. */
import type { TransferFs } from './fs.ts'

function pagePod(): Promise<{ readonly fs: TransferFs }> {
  const shared = (globalThis as { __WEBDSH__?: { pod?: Promise<{ readonly fs: TransferFs }> } }).__WEBDSH__
  return shared?.pod ?? Promise.reject(new Error('this page has no pod'))
}

/**
 * The pod's files, usable before the pod is up: calls wait for it.
 * @returns the files of the page's pod.
 */
export function pageFs(): TransferFs {
  const pod = pagePod()
  // A page without a pod fails each call; the shared promise itself is not a failure to report.
  pod.catch((_noPod: unknown) => {})
  const fs = async (): Promise<TransferFs> => (await pod).fs
  return {
    readdir: async path => (await fs()).readdir(path),
    lstat: async path => (await fs()).lstat(path),
    writeFile: async (path, data, options) => (await fs()).writeFile(path, data, options),
    mkdir: async (path, options) => (await fs()).mkdir(path, options),
    sync: async () => { await (await fs()).sync?.() },
    createReadStream: (path) => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          reader ??= (await fs()).createReadStream(path).getReader()
          const next = await reader.read()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        },
        async cancel(reason) { await reader?.cancel(reason) },
      }, { highWaterMark: 0 })
    },
  }
}
