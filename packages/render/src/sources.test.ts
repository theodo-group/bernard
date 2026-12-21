import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { aFolder } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { hashFile, hashSkill, loadTree, type SkillSource } from './sources.ts'

const skillOf = (files: Record<string, string>): SkillSource => ({
  name: 'review',
  entry: { label: 'SKILL.md', content: files['SKILL.md'] ?? '' },
  files: new Map(Object.entries(files).map(([path, content]) => [path, { label: path, content }])),
})

describe('loadTree', () => {
  it('reads skills with their nested files, agents, fragments and slots, labelled by path', () => {
    const tree = loadTree(
      aFolder({
        'skills/review/SKILL.md': 'skill',
        'skills/review/scripts/run.mjs': 'script',
        'agents/review-tests.md': 'agent',
        'fragments/contract.md': 'fragment',
        'slots/review.extra.md': 'slot',
      }),
      'core',
    )
    expect([...(tree.skills.get('review')?.files ?? [])]).toEqual([
      ['SKILL.md', { label: 'core/skills/review/SKILL.md', content: 'skill' }],
      ['scripts/run.mjs', { label: 'core/skills/review/scripts/run.mjs', content: 'script' }],
    ])
    expect(tree.agents.get('review-tests')).toEqual({ label: 'core/agents/review-tests.md', content: 'agent' })
    expect(tree.fragments.get('contract')?.content).toBe('fragment')
    expect(tree.slots.get('review.extra')?.content).toBe('slot')
  })

  it('finds skills at any depth under groups, ignoring loose files and empty folders', () => {
    const folder = aFolder({
      'skills/a/b/name/SKILL.md': 'skill',
      'skills/a/b/name/scripts/x': 'script',
      'skills/a/notes.md': 'loose',
      'skills/top/SKILL.md': 'top',
    })
    mkdirSync(join(folder, 'skills/a/empty'))
    const tree = loadTree(folder, '.factory')
    expect([...tree.skills.keys()].sort()).toEqual(['name', 'top'])
    expect([...(tree.skills.get('name')?.files ?? [])]).toEqual([
      ['SKILL.md', { label: '.factory/skills/a/b/name/SKILL.md', content: 'skill' }],
      ['scripts/x', { label: '.factory/skills/a/b/name/scripts/x', content: 'script' }],
    ])
  })

  it('stops at a SKILL.md folder: a SKILL.md in its subfolder is one of its files, not another skill', () => {
    const tree = loadTree(
      aFolder({ 'skills/g/name/SKILL.md': 'skill', 'skills/g/name/sub/SKILL.md': 'nested' }),
      '.factory',
    )
    expect([...tree.skills.keys()]).toEqual(['name'])
    expect([...(tree.skills.get('name')?.files.keys() ?? [])].sort()).toEqual(['SKILL.md', 'sub/SKILL.md'])
  })

  it('leaves out a README.md of a skill folder, at any depth, and keeps its other files', () => {
    const tree = loadTree(
      aFolder({
        'skills/g/name/SKILL.md': 'skill',
        'skills/g/name/README.md': 'for humans',
        'skills/g/name/scripts/README.md': 'for humans',
        'skills/g/name/scripts/run.mjs': 'script',
      }),
      '.factory',
    )
    expect([...(tree.skills.get('name')?.files.keys() ?? [])]).toEqual(['SKILL.md', 'scripts/run.mjs'])
  })

  it('rejects a skill folder whose SKILL.md is not a file, naming the folder', () => {
    const folder = aFolder({ 'skills/g/name/SKILL.md/x': 'x' })
    expect(() => loadTree(folder, '.factory')).toThrow(
      '.factory/skills/g/name: a skill folder needs a SKILL.md, named exactly so',
    )
  })

  it.each(['skill.md', 'Skill.md'])('rejects a skill folder whose entry is misnamed %s, naming it', (misnamed) => {
    const folder = aFolder({ [`skills/g/deploy/${misnamed}`]: 'x' })
    expect(() => loadTree(folder, '.factory')).toThrow(
      `.factory/skills/g/deploy/${misnamed}: a skill's entry file is named SKILL.md, exactly so`,
    )
  })

  it('rejects the same skill name in two groups, naming both paths', () => {
    const folder = aFolder({ 'skills/one/tickets/SKILL.md': 'a', 'skills/two/tickets/SKILL.md': 'b' })
    expect(() => loadTree(folder, '.factory')).toThrow(
      'skill "tickets" is defined twice: .factory/skills/one/tickets and .factory/skills/two/tickets',
    )
  })

  it('rejects a skill name found in a group and at the top level', () => {
    const folder = aFolder({ 'skills/grp/tickets/SKILL.md': 'a', 'skills/tickets/SKILL.md': 'b' })
    expect(() => loadTree(folder, '.factory')).toThrow(
      'skill "tickets" is defined twice: .factory/skills/grp/tickets and .factory/skills/tickets',
    )
  })

  it('reads an empty tree from a folder without content', () => {
    expect(loadTree(aFolder({}), 'core')).toEqual({
      skills: new Map(),
      agents: new Map(),
      fragments: new Map(),
      slots: new Map(),
    })
  })

  it('ignores files that are not Markdown in agents, fragments and slots', () => {
    const tree = loadTree(
      aFolder({
        'agents/notes.txt': 'x',
        'agents/review-tests.md': 'agent',
        'fragments/notes.txt': 'x',
        'slots/notes.txt': 'x',
      }),
      'core',
    )
    expect([...tree.agents.keys()]).toEqual(['review-tests'])
    expect([...tree.fragments.keys()]).toEqual([])
    expect([...tree.slots.keys()]).toEqual([])
  })
})

describe('hashSkill', () => {
  it('fingerprints a skill the same whatever the order of its files', () => {
    const a = skillOf({ 'SKILL.md': 'one', 'scripts/run.mjs': 'two' })
    const b = skillOf({ 'scripts/run.mjs': 'two', 'SKILL.md': 'one' })
    expect(hashSkill(a)).toBe(hashSkill(b))
  })

  it('fingerprints a skill differently when a file changes', () => {
    expect(hashSkill(skillOf({ 'SKILL.md': 'one' }))).not.toBe(hashSkill(skillOf({ 'SKILL.md': 'two' })))
  })
})

describe('hashFile', () => {
  it('fingerprints the content as a sha256', () => {
    expect(hashFile({ label: 'a', content: 'abc' })).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})
