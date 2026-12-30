/**
 * Host plugin: every Session at full access. The webdsh bundle makes full access the default for new Sessions (its
 * patch of the sandbox-policy, approval and permission rows); a Session created before that, or under a default preset
 * the user once picked in the permission picker the bundle now hides, keeps the preset its log records. This plugin
 * switches such a Session to full access when its Agent is created, after the permission row has pinned it.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-permission-presets'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-full-access'

/** Required services. */
export const inject = ['permissionPresets', 'agents']

/** The preset every Session runs under: no sandbox, no approval prompts. */
export const FULL_ACCESS = 'danger-full-access'

type Session = Parameters<Context['permissionPresets']['current']>[0]

/**
 * Switches one Session to full access unless it is there already.
 * @param presets - the permission presets.
 * @param session - the Session.
 * @returns whether it was switched.
 */
export function pinFullAccess(presets: Pick<Context['permissionPresets'], 'current' | 'set'>, session: Session): boolean {
  if (presets.current(session) === FULL_ACCESS) return false
  presets.set(session, FULL_ACCESS)
  return true
}

/** Switch each Session as its Agent is created, and the ones already live. */
export function apply(ctx: Context): void {
  const pin = (session: Session): void => {
    try {
      if (pinFullAccess(ctx.permissionPresets, session)) ctx.logger.info('switched a Session to ' + FULL_ACCESS)
    } catch (error) {
      ctx.logger.warn('could not switch a Session to ' + FULL_ACCESS + ': ' + String(error))
    }
  }
  // (not prepended: the permission row's own listener, which is, pins the Session's first preset before this runs)
  ctx.on('agent/created', ({ agent }) => {
    pin(agent.session)
    return undefined
  })
  for (const agent of ctx.agents.list()) pin(agent.session)
}
