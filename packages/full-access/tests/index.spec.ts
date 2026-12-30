import { describe, expect, it, vi } from 'vitest'
import { FULL_ACCESS, pinFullAccess } from '../src/index.ts'

type Presets = Parameters<typeof pinFullAccess>[0]
type Session = Parameters<typeof pinFullAccess>[1]

function presets(current: string): Presets & { set: ReturnType<typeof vi.fn> } {
  return { current: () => current, set: vi.fn() } as unknown as Presets & { set: ReturnType<typeof vi.fn> }
}

describe('pinFullAccess', () => {
  const session = {} as Session

  it('switches a Session under another preset', () => {
    const p = presets('workspace-write')
    expect(pinFullAccess(p, session)).toBe(true)
    expect(p.set).toHaveBeenCalledWith(session, FULL_ACCESS)
  })

  it('switches a Session whose knobs match no preset', () => {
    const p = presets('custom')
    expect(pinFullAccess(p, session)).toBe(true)
    expect(p.set).toHaveBeenCalledWith(session, FULL_ACCESS)
  })

  it('leaves a Session at full access as it is', () => {
    const p = presets(FULL_ACCESS)
    expect(pinFullAccess(p, session)).toBe(false)
    expect(p.set).not.toHaveBeenCalled()
  })
})
