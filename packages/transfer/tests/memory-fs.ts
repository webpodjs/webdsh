// An in-memory pod file system for the tests: the part of pod.fs the package uses.
import type { TransferFs, TransferStat } from '../src/client/fs.ts'

type Node = { type: 'file'; data: Uint8Array; mode: number } | { type: 'dir'; mode: number } | { type: 'symlink' }

export interface MemoryFs extends TransferFs {
  readonly nodes: Map<string, Node>
  file(path: string): string | undefined
}

export function memoryFs(initial: Record<string, string | Uint8Array | { symlink: string } | null> = {}): MemoryFs {
  const nodes = new Map<string, Node>([['/', { type: 'dir', mode: 0o755 }]])
  const parent = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'
  const mkdirs = (path: string): void => {
    if (nodes.has(path)) return
    mkdirs(parent(path))
    nodes.set(path, { type: 'dir', mode: 0o755 })
  }
  for (const [path, value] of Object.entries(initial)) {
    mkdirs(parent(path))
    if (value === null) mkdirs(path)
    else if (typeof value === 'string') nodes.set(path, { type: 'file', data: new TextEncoder().encode(value), mode: 0o644 })
    else if (value instanceof Uint8Array) nodes.set(path, { type: 'file', data: value, mode: 0o644 })
    else nodes.set(path, { type: 'symlink' })
  }
  const get = (path: string): Node => {
    const node = nodes.get(path)
    if (node === undefined) throw new Error(`ENOENT ${path}`)
    return node
  }
  return {
    nodes,
    file: (path) => { const node = nodes.get(path); return node?.type === 'file' ? new TextDecoder().decode(node.data) : undefined },
    readdir: async (path) => {
      if (get(path).type !== 'dir') throw new Error(`ENOTDIR ${path}`)
      const prefix = path === '/' ? '/' : `${path}/`
      return [...nodes].filter(([p]) => p !== path && p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
        .map(([p, n]) => ({ name: p.slice(prefix.length), type: n.type }))
    },
    lstat: async (path): Promise<TransferStat> => {
      const node = get(path)
      return { type: node.type, size: node.type === 'file' ? node.data.length : 0, mode: node.type === 'symlink' ? 0o777 : node.mode, mtime: Date.UTC(2026, 0, 2, 3, 4, 6) }
    },
    createReadStream: (path) => {
      const node = get(path)
      if (node.type !== 'file') throw new Error(`EISDIR ${path}`)
      let at = 0
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (at >= node.data.length) { controller.close(); return }
          controller.enqueue(node.data.slice(at, at + 7))
          at += 7
        },
      })
    },
    writeFile: async (path, data, options) => {
      if (get(parent(path)).type !== 'dir') throw new Error(`ENOTDIR ${path}`)
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(await new Response(data).arrayBuffer())
      nodes.set(path, { type: 'file', data: bytes, mode: options?.mode ?? 0o644 })
    },
    mkdir: async (path, options) => {
      if (options?.recursive) mkdirs(path)
      else { get(parent(path)); nodes.set(path, { type: 'dir', mode: 0o755 }) }
    },
  }
}
