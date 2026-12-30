/**
 * Host plugin: what the agent should know of the pod it runs in. A system-prompt section (where commands run, wpm,
 * Linux on demand, the network) and the WebPod skills, copied into the workspace and found there by a skill-filesystem
 * provider of their own.
 */
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import * as skillFilesystem from '@deepseek-ai/dsh-skill-filesystem'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { WEBPOD_GUIDANCE, WEBPOD_SECTION } from './guidance.ts'
import { syncSkills } from './skills.ts'

export { WEBPOD_GUIDANCE, WEBPOD_SECTION } from './guidance.ts'
export { MANIFEST, syncSkills, type SyncResult } from './skills.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-webpod-context'

/** Required services. */
export const inject = ['systemPrompt']

/** Where the skills go: in the pod's persistent workspace. */
export const DEFAULT_SKILLS_DIRECTORY = '/workspace/.webdsh/skills'

/** The package's skills, beside lib/ (and src/). */
const SKILLS_SOURCE = fileURLToPath(new URL('../skills', import.meta.url))

export interface Config {
  /** The directory the skills are copied into and found in. */
  readonly skillsDirectory?: string
}

/** Register the section; copy the skills and mount their provider. */
export async function apply(ctx: Context, config: Config = {}): Promise<void> {
  ctx.systemPrompt.section({
    name: WEBPOD_SECTION,
    order: ctx.systemPrompt.getSectionOrder('WEB_SURFACE'),
    interpolate: false,
    text: WEBPOD_GUIDANCE,
    retirement: 'The WebDSH environment notes no longer apply.',
  })
  const directory = config.skillsDirectory ?? DEFAULT_SKILLS_DIRECTORY
  try {
    await syncSkills(SKILLS_SOURCE, directory)
  } catch (error) {
    // The skills a pod already has stay usable; the next start tries again.
    ctx.logger.warn('webpod skills: could not refresh ' + directory + ': ' + String(error))
  }
  ctx.plugin(skillFilesystem, { providerName: 'webdsh', includeDefaultRoots: false, customSkillDirs: [directory] })
}
