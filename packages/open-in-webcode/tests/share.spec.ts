import { describe, expect, it } from 'vitest'
import { shareFailure } from '../src/client/share.ts'

const failed = (code?: string): Error => Object.assign(new Error('x'), code === undefined ? {} : { code })

describe('shareFailure', () => {
  it("leaves the action as it is for the user's own doing: the tab closed, Cancel in WebCode", () => {
    expect(shareFailure(failed('ECANCELED'))).toEqual({ again: true, key: 'shared.closed' })
    expect(shareFailure(failed('EPERM'))).toEqual({ again: true, key: 'shared.declined' })
  })

  it('has it open a copy next for anything else', () => {
    expect(shareFailure(failed('EACCES'))).toEqual({ again: false, key: 'shared.refused' })
    expect(shareFailure(failed('ETIMEDOUT'))).toEqual({ again: false, key: 'shared.timeout' })
    expect(shareFailure(failed('ENOSYS'))).toEqual({ again: false })
    expect(shareFailure(failed())).toEqual({ again: false })
    expect(shareFailure('a string')).toEqual({ again: false })
  })
})
