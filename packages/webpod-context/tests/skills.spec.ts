import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MANIFEST, syncSkills } from '../src/skills.ts'

let root: string
let source: string
let target: string

async function put(dir: string, rel: string, text: string): Promise<void> {
  await mkdir(join(dir, rel, '..'), { recursive: true })
  await writeFile(join(dir, rel), text)
}
const read = (rel: string) => readFile(join(target, rel), 'utf8')
const exists = (path: string) => stat(path).then(() => true, () => false)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'webpod-skills-'))
  source = join(root, 'source')
  target = join(root, 'workspace', '.webdsh', 'skills')
  await put(source, 'a/SKILL.md', 'a1')
  await put(source, 'b/SKILL.md', 'b1')
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

describe('syncSkills', () => {
  it('copies the skills into a new directory and records them', async () => {
    const result = await syncSkills(source, target)
    expect(result.written.sort()).toEqual(['a/SKILL.md', 'b/SKILL.md'])
    expect(await read('a/SKILL.md')).toBe('a1')
    const manifest = JSON.parse(await read(MANIFEST))
    expect(Object.keys(manifest.files).sort()).toEqual(['a/SKILL.md', 'b/SKILL.md'])
  })

  it('updates the files the user left as they were', async () => {
    await syncSkills(source, target)
    await put(source, 'a/SKILL.md', 'a2')
    const result = await syncSkills(source, target)
    expect(result.written).toEqual(['a/SKILL.md'])
    expect(await read('a/SKILL.md')).toBe('a2')
  })

  it('keeps a file the user changed, across later updates', async () => {
    await syncSkills(source, target)
    await writeFile(join(target, 'a/SKILL.md'), 'mine')
    await put(source, 'a/SKILL.md', 'a2')
    expect((await syncSkills(source, target)).kept).toEqual(['a/SKILL.md'])
    await put(source, 'a/SKILL.md', 'a3')
    expect((await syncSkills(source, target)).kept).toEqual(['a/SKILL.md'])
    expect(await read('a/SKILL.md')).toBe('mine')
  })

  it('takes a file that already has the shipped content as its own', async () => {
    await put(target, 'a/SKILL.md', 'a1')
    expect((await syncSkills(source, target)).written).toEqual(['b/SKILL.md'])
    await put(source, 'a/SKILL.md', 'a2')
    await syncSkills(source, target)
    expect(await read('a/SKILL.md')).toBe('a2')
  })

  it('brings back a deleted skill', async () => {
    await syncSkills(source, target)
    await rm(join(target, 'b'), { recursive: true })
    expect((await syncSkills(source, target)).written).toEqual(['b/SKILL.md'])
  })

  it('removes a skill the package no longer has, unless the user changed it', async () => {
    await put(source, 'c/SKILL.md', 'c1')
    await put(source, 'd/SKILL.md', 'd1')
    await syncSkills(source, target)
    await writeFile(join(target, 'd/SKILL.md'), 'mine')
    await rm(join(source, 'c'), { recursive: true })
    await rm(join(source, 'd'), { recursive: true })
    const result = await syncSkills(source, target)
    expect(result.removed).toEqual(['c/SKILL.md'])
    expect(await exists(join(target, 'c'))).toBe(false)
    expect(await read('d/SKILL.md')).toBe('mine')
  })

  it('starts over from a manifest it cannot read', async () => {
    await syncSkills(source, target)
    await writeFile(join(target, MANIFEST), '{')
    await writeFile(join(target, 'a/SKILL.md'), 'mine')
    expect((await syncSkills(source, target)).kept).toEqual(['a/SKILL.md'])
  })
})
