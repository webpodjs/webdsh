import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WEBPOD_GUIDANCE } from '../src/guidance.ts'

const SKILLS = join(import.meta.dirname, '..', 'skills')

describe('the skills', () => {
  it('each has a SKILL.md with a kebab-case name equal to its directory, and a description', async () => {
    const dirs = await readdir(SKILLS)
    expect(dirs.sort()).toEqual(['webpod-linux', 'webpod-python', 'webpod-tools'])
    for (const dir of dirs) {
      const text = await readFile(join(SKILLS, dir, 'SKILL.md'), 'utf8')
      const front = /^---\n([\s\S]*?)\n---\n/u.exec(text)?.[1] ?? ''
      expect(front).toMatch(new RegExp('^name: ' + dir + '$', 'mu'))
      // Quoted: an unquoted value with ": " in it is not YAML, and the provider drops the skill.
      expect(front).toMatch(/^description: "[^\n]+"$/mu)
    }
  })

  it('are the ones the guidance names', () => {
    for (const name of ['webpod-tools', 'webpod-python', 'webpod-linux']) expect(WEBPOD_GUIDANCE).toContain(name)
  })
})
