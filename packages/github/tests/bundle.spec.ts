// Loads the built Client bundle (npm run build first) the way the page's module loader does, against stand-in services.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const bundle = new URL('../lib/client.js', import.meta.url)

function load(): Record<string, any> {
  let exports: Record<string, any> | undefined
  const window = { __ModuleLoader__: { load: ({ id, factory }: { id: string; factory: (r: (m: string) => unknown) => Record<string, any> }) => {
    expect(id).toBe('@webdsh/dsh-github')
    exports = factory((m) => { throw new Error(`unexpected module ${m}`) })
  } } }
  new Function('window', readFileSync(bundle, 'utf8'))(window)
  return exports!
}

describe.skipIf(!existsSync(bundle))('Client bundle', () => {
  it("registers the GitHub Settings page, which renders the account's section", () => {
    const plugin = load()
    expect(plugin.inject).toEqual(['slots'])
    const slots: { spec: any; component: any }[] = []
    const ctx = {
      effect: (f: () => unknown) => { f() },
      slots: { inject: (_name: string, f: () => unknown) => f(), register: (spec: unknown, component: unknown) => { slots.push({ spec, component }); return () => {} } },
    }
    plugin.apply(ctx)
    expect(slots).toHaveLength(1)
    const { spec, component } = slots[0]!
    expect(spec).toMatchObject({ name: 'settings.section', id: 'webdsh-github' })
    expect(spec.label()).toBe('GitHub')
    const rendered: unknown[] = []
    component({ ...spec.inject(), renderFactorySlot: (...args: unknown[]) => { rendered.push(args); return null } })
    expect(rendered).toEqual([['connector.account', { account: 'webdsh-github', presentation: 'section' }]])
  })
})
