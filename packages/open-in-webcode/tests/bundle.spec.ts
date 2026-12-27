// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { readFileSync, existsSync } from 'node:fs'
import { createElement, type ReactNode } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const bundle = new URL('../lib/client.js', import.meta.url)
const Button = (props: { children?: ReactNode; title?: string }): ReactNode => createElement('button', { title: props.title }, props.children)

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-open-in-webcode')
    exports = factory((m) => {
      if (m === 'react') return React
      if (m === 'react/jsx-runtime') return jsxRuntime
      if (m === '@deepseek-ai/dsh-client-ui-primitives') return { Button }
      throw new Error(`unexpected module ${m}`)
    })
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it('adds the action to the Session header for a Session with a folder', () => {
    const plugin = load()
    const slots: { spec: any; component: any }[] = []
    plugin.apply({
      effect: (f: () => unknown) => { f() },
      locale: { register: () => () => {} },
      slots: { inject: (_name: string, f: () => unknown) => f(), register: (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} } },
    })
    expect(slots.map(s => s.spec.name)).toEqual(['conversation.session.header.utilities'])
    const render = (cwd: string | undefined): string => renderToStaticMarkup(createElement(slots[0]!.component, {
      ...slots[0]!.spec.inject(), sessionId: 's1', t: (k: string) => k,
      useSessions: (select: (state: unknown) => unknown) => select({ byId: { s1: { cwd } } }),
    }))
    expect(render('/workspace/app')).toContain('open')
    expect(render(undefined)).toBe('')
  })
})
