import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authorOf } from '#cli/author.ts'

describe('the author of an allowance', () => {
  let root = ''
  beforeEach(() => {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null')
    vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null')
    root = mkdtempSync(join(tmpdir(), 'bernard-author-'))
    execFileSync('git', ['init', '-q'], { cwd: root })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  it('is the git identity of the project, before $USER', async () => {
    execFileSync('git', ['config', 'user.name', 'Bernard'], { cwd: root })

    expect(await authorOf(root, { USER: 'alice' })).toBe('Bernard')
  })

  it('is $USER when the project has no git identity', async () => {
    expect(await authorOf(root, { USER: 'alice' })).toBe('alice')
  })

  it('is unknown when there is neither', async () => {
    expect(await authorOf(root, {})).toBe('unknown')
  })
})
