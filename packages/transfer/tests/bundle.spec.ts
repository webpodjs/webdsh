// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { existsSync, readFileSync } from 'node:fs'
import { createElement, type ReactNode } from 'react'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { memoryFs } from './memory-fs.ts'

const bundle = new URL('../lib/client.js', import.meta.url)
const Button = (props: { title?: string; 'aria-label'?: string }): ReactNode => createElement('button', { title: props.title, 'aria-label': props['aria-label'] })
const Passthrough = (props: { children?: ReactNode; anchor?: ReactNode }): ReactNode => createElement(React.Fragment, null, props.anchor ?? props.children)
const Icon = (): ReactNode => null

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-transfer')
    exports = factory((m) => {
      if (m === 'react') return React
      if (m === 'react/jsx-runtime') return jsxRuntime
      if (m === '@deepseek-ai/dsh-client-ui-primitives') {
        return { Button, Menu: Passthrough, Modal: Passthrough, Tooltip: Passthrough, IconUploadOutlineRegular: Icon, IconDownloadOutlineRegular: Icon }
      }
      throw new Error(`unexpected module ${m}`)
    })
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

interface Mounted {
  readonly slots: { spec: any; component: any }[]
  readonly menus: any[]
}

function mount(): Mounted {
  const slots: { spec: any; component: any }[] = []
  const menus: any[] = []
  const register = (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} }
  load().apply({
    effect: (f: () => unknown) => { f() },
    locale: { register: () => () => {}, bind: () => (k: string) => k },
    sessions: { list: { getSnapshot: () => ({ byId: { s1: { cwd: '/workspace/app' } } }) } },
    contextMenus: { register: (c: unknown) => { menus.push(c); return () => {} }, notify: () => {} },
    slots: {
      inject: (_name: string, f: () => unknown) => {
        const result = f()
        if (result !== null && typeof result === 'object' && Symbol.iterator in result) [...(result as Iterable<unknown>)]
      },
      register,
    },
  })
  return { slots, menus }
}

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it('registers the files page\'s actions, the import, the export, and the tree\'s menu entries', () => {
    const { slots, menus } = mount()
    expect(slots.map(s => s.spec.key ?? s.spec.name)).toEqual([
      'sidebar.right.tab.files.actions', 'sidebar.workspaces.header.action', 'webdsh.workspace.source',
      'conversation.session.header.utilities', 'webdsh-transfer.upload', 'webdsh-transfer.download',
    ])
    expect(menus.map(m => [m.id, m.target])).toEqual([['webdsh-transfer.directory', 'directory'], ['webdsh-transfer.file', 'file']])
  })

  it('renders its controls for the pod\'s files only', () => {
    const { slots } = mount()
    const render = (name: string, props: Record<string, unknown>): string => {
      const slot = slots.find(s => s.spec.name === name)!
      return renderToStaticMarkup(createElement(slot.component, { ...slot.spec.inject(), t: (k: string) => k, ...props }))
    }
    expect(render('sidebar.right.tab.files.actions', { absolutePath: '/workspace/app' })).toContain('download.folder')
    expect(render('sidebar.right.tab.files.actions', { absolutePath: '/srv', hostId: 'remote' })).toBe('')
    expect(render('sidebar.workspaces.header.action', { busy: false, addWorkspace: async () => true })).toContain('import')
    // The new Session's Add workspace: a row for each import, drawn by the list's own row.
    const row = ({ source, label }: { source: string; label: string }) => createElement('li', { 'data-source': source }, label)
    const source = { listing: true, chosen: undefined, row, busy: false, onPicked: () => {}, onCancel: () => {}, onError: () => {} }
    expect(render('webdsh.workspace.source', source)).toBe('<li data-source="webdsh-transfer.zip">source.zip</li>')
    expect(render('webdsh.workspace.source', { ...source, listing: false })).toBe('')
    const session = (cwd: string | undefined) => ({ sessionId: 's1', useSessions: (select: (s: unknown) => unknown) => select({ byId: { s1: { cwd } } }) })
    expect(render('conversation.session.header.utilities', session('/workspace/app'))).toContain('export')
    expect(render('conversation.session.header.utilities', session(undefined))).toBe('')
  })

  it('offers a folder\'s upload and download, and a streamed download for a file over the Client\'s limit', async () => {
    const big = new Uint8Array(32 * 1024 * 1024 + 1)
    ;(globalThis as { __WEBDSH__?: unknown }).__WEBDSH__ = { pod: Promise.resolve({ fs: memoryFs({ '/workspace/app/big.bin': big, '/workspace/app/small.txt': 'x' }) }) }
    try {
      const { menus } = mount()
      const [directory, file] = menus
      const signal = new AbortController().signal
      expect((await directory.resolve({ sessionId: 's1', path: '/workspace/app' }, signal)).map((a: any) => a.id)).toEqual(expect.arrayContaining(['upload', 'download']))
      expect(await directory.resolve({ sessionId: 's1', path: '/srv', hostId: 'remote' }, signal)).toEqual([])
      expect((await file.resolve({ sessionId: 's1', path: 'big.bin' }, signal)).map((a: any) => a.id)).toEqual(['download'])
      expect(await file.resolve({ sessionId: 's1', path: '/workspace/app/small.txt' }, signal)).toEqual([])
    } finally {
      delete (globalThis as { __WEBDSH__?: unknown }).__WEBDSH__
    }
  })
})
