// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const bundle = new URL('../lib/client.js', import.meta.url)
const require = createRequire(import.meta.url)

/** The page's modules: React as it is, the primitives as plain elements. */
function loaderModule(m: string): unknown {
  if (m === 'react' || m === 'react/jsx-runtime') return require(m)
  if (m === '@deepseek-ai/dsh-client-ui-primitives') {
    const React = require('react') as typeof import('react')
    const tag = (name: string) => ({ children, icon: _icon, variant: _variant, size: _size, tone: _tone, state: _state, ...rest }: Record<string, unknown>) =>
      React.createElement('span', { 'data-primitive': name, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v === 'string')) }, children as never)
    const names = ['Button', 'IconCopyOutlineRegular', 'IconSearchOutlineRegular', 'Input', 'Modal', 'StateDot', 'Tag', 'Tooltip']
    return { writeClipboard: async () => true, ...Object.fromEntries(names.map(name => [name, tag(name)])) }
  }
  throw new Error(`unexpected module ${m}`)
}

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-github')
    exports = factory(loaderModule)
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it('registers the GitHub Settings page, the workspace list action and the workspace source', async () => {
    const plugin = load()
    expect(plugin.inject).toEqual(['slots', 'locale', 'remote', 'remote:connectorAccounts'])
    const slots: { spec: any; component: any }[] = []
    const locales: unknown[] = []
    const ctx = {
      effect: (f: () => unknown) => { f() },
      locale: { register: (...args: unknown[]) => { locales.push(args); return () => {} }, resolveText: (text: { en: string }) => text.en },
      remote: {
        connectorAccounts: { watch: () => undefined, start: async () => 'op', cancel: async () => {} },
        $stream: () => ({
          [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
          dispose: async () => {},
        }),
      },
      slots: { inject: (_name: string, f: () => unknown) => f(), register: (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} } },
    }
    plugin.apply(ctx)
    expect(locales).toHaveLength(1)
    expect(slots.map(s => [s.spec.name, s.spec.id])).toEqual([
      ['settings.section', 'webdsh-github'],
      ['sidebar.workspaces.header.action', 'webdsh-github'],
      ['webdsh.workspace.source', 'webdsh-github'],
    ])
    const settings = slots[0]!
    expect(settings.spec.label()).toBe('GitHub')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const React = require('react') as typeof import('react')
    const html = renderToStaticMarkup(React.createElement(settings.component, { ...settings.spec.inject(), t: (key: string) => key }))
    expect(html).toContain('<h2')
    expect(html).toContain('data-account-state="unavailable"')
  })
})
