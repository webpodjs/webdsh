// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { existsSync, readFileSync } from 'node:fs'
import { createElement, type ReactNode } from 'react'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const bundle = new URL('../lib/client.js', import.meta.url)
const Modal = (props: { open: boolean; title?: string; children?: ReactNode }): ReactNode =>
  props.open ? createElement('dialog', { 'aria-label': props.title }, props.children) : null
const Icon = (): ReactNode => null

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-workspace-sources')
    exports = factory((m) => {
      if (m === 'react') return React
      if (m === 'react/jsx-runtime') return jsxRuntime
      if (m === '@deepseek-ai/dsh-client-ui-primitives') return { Modal, IconFolderCloseRegular: Icon }
      throw new Error(`unexpected module ${m}`)
    })
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

function mount(): { spec: any; component: any }[] {
  const slots: { spec: any; component: any }[] = []
  load().apply({
    effect: (f: () => unknown) => { f() },
    locale: { register: () => () => {} },
    slots: {
      inject: (_name: string, f: () => unknown) => { f() },
      register: (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} },
    },
  })
  return slots
}

const flow = { open: true, busy: false, onPicked: () => {}, onCancel: () => {}, onError: () => {} }
const factory = (name: string, owner: { open: boolean }) => owner.open ? createElement('output', { 'data-factory': name }) : null

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it('fills the four directory flows, the new Session\'s with the sources\' list', () => {
    const slots = mount()
    expect(slots.map(s => s.spec.name)).toEqual([
      'conversation.hero.workspace.directoryFlow', 'sidebar.workspaces.directoryFlow',
      'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow',
    ])
    expect(slots[0]!.spec.children).toEqual({ 'webdsh.workspace.source': { kind: 'list', scope: 'root' } })
  })

  it('opens the folder dialog at once outside the new Session', () => {
    const slots = mount()
    const html = (open: boolean) => renderToStaticMarkup(createElement(slots[1]!.component, { ...flow, open, renderFactorySlot: factory }))
    expect(html(true)).toBe('<output data-factory="directory.browser.web"></output>')
    expect(html(false)).toBe('')
  })

  it('lists Choose a folder, then the other sources\' rows', () => {
    const slots = mount()
    const seen: { listing: boolean; chosen: string | undefined }[] = []
    const renderSlot = (_name: string, owner: any) => {
      seen.push({ listing: owner.listing, chosen: owner.chosen })
      return owner.listing ? owner.row({ source: 'clone', icon: null, label: 'Clone' }) : null
    }
    const html = renderToStaticMarkup(createElement(slots[0]!.component, {
      ...flow, renderFactorySlot: factory, renderSlot, t: (k: string) => k,
    }))
    expect(html).toContain('<dialog aria-label="title">')
    expect(html.indexOf('data-workspace-source="browse"')).toBeLessThan(html.indexOf('data-workspace-source="clone"'))
    expect(html).not.toContain('data-factory')
    expect(seen).toEqual([{ listing: true, chosen: undefined }])
    const closed = renderToStaticMarkup(createElement(slots[0]!.component, {
      ...flow, open: false, renderFactorySlot: factory, renderSlot, t: (k: string) => k,
    }))
    expect(closed).toBe('')
  })
})
