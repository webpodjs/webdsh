import { describe, expect, it } from 'vitest'
import { copyFolder, MAX_FILE_BYTES, originRepository, type CopyFs } from '../src/client/collect.ts'

type Node = { type: 'file'; size: number } | { type: 'dir'; children: Record<string, Node> } | { type: 'symlink' }

function memoryFs(tree: Record<string, Node>): CopyFs {
  const find = (path: string): Node => {
    let node: Node = { type: 'dir', children: tree }
    for (const part of path.split('/').filter(Boolean)) {
      if (node.type !== 'dir' || node.children[part] === undefined) throw new Error(`ENOENT ${path}`)
      node = node.children[part]!
    }
    return node
  }
  return {
    readdir: async (path) => {
      const node = find(path)
      if (node.type !== 'dir') throw new Error('ENOTDIR')
      return Object.entries(node.children).map(([name, child]) => ({ name, type: child.type }))
    },
    lstat: async (path) => { const node = find(path); return { type: node.type, size: node.type === 'file' ? node.size : 0 } },
    readFile: async (path) => { const node = find(path); return new Uint8Array(node.type === 'file' ? node.size : 0) },
  }
}

describe('copyFolder', () => {
  it('copies regular files and leaves dependencies, git and links out', async () => {
    const fs = memoryFs({ w: { type: 'dir', children: {
      'package.json': { type: 'file', size: 10 },
      src: { type: 'dir', children: { 'a.ts': { type: 'file', size: 3 } } },
      node_modules: { type: 'dir', children: { x: { type: 'file', size: 1 } } },
      '.git': { type: 'dir', children: { config: { type: 'file', size: 1 } } },
      link: { type: 'symlink' },
      big: { type: 'file', size: MAX_FILE_BYTES + 1 },
    } } })
    const copy = await copyFolder(fs, '/w/')
    expect(Object.keys(copy.files).sort()).toEqual(['package.json', 'src/a.ts'])
    expect(copy).toMatchObject({ bytes: 13, skipped: 1, truncated: false })
  })
})

describe('originRepository', () => {
  it('reads https and scp-style origins', () => {
    expect(originRepository('[core]\n\tbare = false\n[remote "origin"]\n\turl = https://github.com/acme/app.git\n')).toBe('github.com/acme/app')
    expect(originRepository('[remote "origin"]\n  url = git@github.com:acme/app.git')).toBe('github.com/acme/app')
    expect(originRepository('[remote "origin"]\n  url = https://token@gitlab.com/acme/app')).toBe('gitlab.com/acme/app')
  })

  it('ignores other remotes and local paths', () => {
    expect(originRepository('[remote "upstream"]\n  url = https://github.com/a/b.git')).toBeUndefined()
    expect(originRepository('[remote "origin"]\n  url = /srv/repo.git')).toBeUndefined()
  })
})
