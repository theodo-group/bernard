import { matchesGlob } from 'node:path'
import { describe, expect, it } from 'vitest'
import { globsOutside } from './globs-outside.ts'

describe('the globs outside folders', () => {
  const copilot = globsOutside(['.factory/**', '.github/agents/**', '.github/skills/**'])

  it('excludes each folder at the level it sits in', () => {
    expect(globsOutside(['.factory/**', '.claude/**'])).toEqual(['!(.factory|.claude)', '!(.factory|.claude)/**'])
    expect(copilot).toEqual([
      '!(.factory|.github)',
      '!(.factory|.github)/**',
      '.github/!(agents|skills)',
      '.github/!(agents|skills)/**',
    ])
  })

  it.each(['package.json', 'src/api/users.ts', '.github/workflows/ci.yml', '.github/dependabot.yml'])(
    'matches %s',
    (path) => {
      expect(copilot.some((glob) => matchesGlob(path, glob))).toBe(true)
    },
  )

  it.each(['.factory/factory.config.ts', '.github/skills/implement/SKILL.md', '.github/agents/review-tests.md'])(
    'leaves out %s',
    (path) => {
      expect(copilot.some((glob) => matchesGlob(path, glob))).toBe(false)
    },
  )
})
