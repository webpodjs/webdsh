// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { readFileSync, existsSync } from 'node:fs'
import { createElement, type ReactNode } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const bundle = new URL('../lib/client.js', import.meta.url)
const Stub = (props: { children?: ReactNode }): ReactNode => createElement('span', null, props.children)
const primitives = Object.fromEntries(['Button', 'GuideArtworkBrowser', 'IconChevronLeftOutlineRegular', 'IconChevronRightOutlineRegular',
  'IconRefreshOutlineRegular', 'IconRightUpOutlineRegular'].map(name => [name, Stub]))

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-preview')
    exports = factory((m) => {
      if (m === 'react') return React
      if (m === 'react/jsx-runtime') return jsxRuntime
      if (m === '@deepseek-ai/dsh-client-ui-primitives') return primitives
      throw new Error(`unexpected module ${m}`)
    })
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it('takes over the browser tab kind and registers its body and the open_preview card', () => {
    const plugin = load()
    expect(plugin.inject).toEqual(['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'])
    const types: any[] = []
    const slots: { spec: any; component: any }[] = []
    const opened: unknown[] = []
    const ctx = {
      effect: (f: () => unknown) => { f() },
      locale: { bind: () => (key: string) => key, register: () => () => {} },
      sidebarRightTabs: { register: (d: unknown) => { types.push(d); return () => {} } },
      sidebarRight: { openTab: (...args: unknown[]) => { opened.push(args) } },
      slots: { inject: (_name: string, f: () => unknown) => f(), register: (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} } },
    }
    plugin.apply(ctx)
    expect(types).toMatchObject([{ kind: 'browser', priority: 'extension', id: '@webdsh/dsh-preview/browser', multiple: true }])
    expect(slots.map(s => [s.spec.name, s.spec.key])).toEqual([
      ['sidebar.right.pane.tab', '@webdsh/dsh-preview/browser'],
      ['tool.call.toolview', 'open_preview'],
    ])
    slots[1]!.spec.inject().openPreview('http://localhost:5173/')
    expect(opened).toEqual([['browser', { params: { url: 'http://localhost:5173/' } }]])

    const tab = { id: 't1', navigation: { revision: 0, params: undefined }, actions: { bindCommands: () => () => {} } }
    const html = renderToStaticMarkup(createElement(slots[0]!.component, { ...slots[0]!.spec.inject(), useTabInfo: () => ({ tab }), t: (k: string) => k }))
    expect(html).toContain('ports.title')
    expect(html).toContain('ports.empty')
  })
})
