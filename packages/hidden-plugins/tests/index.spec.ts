import { describe, expect, it } from 'vitest'
import { HIDDEN_BUNDLES, hideBundles, specName, type PluginManagerLike } from '../src/index.ts'

function manager(names: string[]): PluginManagerLike & { installed: string[] } {
  const installed: string[] = []
  return {
    installed,
    listBundles: async () => names.map(name => ({ name, title: name })),
    installBundle: async (spec: string) => { installed.push(spec); return { ok: true } },
  }
}

describe('hideBundles', () => {
  it("leaves the Codex and Claude Code subagents out of the listing, and puts the manager's own back", async () => {
    const m = manager(['@deepseek-ai/dsh-timeline', ...HIDDEN_BUNDLES, '@acme/dsh-tools'])
    const own = m.listBundles
    const restore = hideBundles(m, new Set(HIDDEN_BUNDLES))
    expect((await m.listBundles()).map(b => b.name)).toEqual(['@deepseek-ai/dsh-timeline', '@acme/dsh-tools'])
    restore()
    expect(m.listBundles).toBe(own)
    expect((await m.listBundles()).length).toBe(4)
  })

  it('refuses to install one of them, and installs the others', async () => {
    const m = manager([])
    hideBundles(m, new Set(HIDDEN_BUNDLES))
    await expect(m.installBundle('@deepseek-ai/dsh-subagent-codex@0.4.0-rc.2')).rejects.toThrow('cannot run in WebDSH')
    await expect(m.installBundle(' @deepseek-ai/dsh-subagent-claude-code ')).rejects.toThrow('cannot run in WebDSH')
    await m.installBundle('@acme/dsh-tools@1.0.0', { requestId: 'x' })
    expect(m.installed).toEqual(['@acme/dsh-tools@1.0.0'])
  })
})

describe('specName', () => {
  it('reads the package a spec names', () => {
    expect(specName('@deepseek-ai/dsh-subagent-codex@0.4.0')).toBe('@deepseek-ai/dsh-subagent-codex')
    expect(specName('@deepseek-ai/dsh-subagent-codex')).toBe('@deepseek-ai/dsh-subagent-codex')
    expect(specName('left-pad@^1')).toBe('left-pad')
    expect(specName('left-pad')).toBe('left-pad')
  })
})
