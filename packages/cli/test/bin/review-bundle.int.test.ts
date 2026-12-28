import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'

function repoWithAChange(): string {
  const repo = tempFolder('factory-review-bundle-')
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args])
  git('init', '-q')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 1\n')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'start')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 2\n')
  return repo
}

describe('bernard review-bundle', () => {
  it('builds the bundle in a working copy that has no .factory/node_modules, as a step worktree has none', () => {
    const repo = repoWithAChange()

    const { status, stdout } = spawnSync(process.execPath, [bin, 'review-bundle', '--scope', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
    })

    expect(existsSync(join(repo, '.factory/node_modules'))).toBe(false)
    expect(status).toBe(0)
    expect(stdout).toContain('- Scope: HEAD')
    expect(stdout).toContain('> 1 | export const a = 2')
  })

  it("exits with the script's code when it refuses its arguments, and writes no bundle", () => {
    const repo = repoWithAChange()
    const out = join(repo, 'tmp/review.bundle.md')

    const { status, stderr } = spawnSync(
      process.execPath,
      [bin, 'review-bundle', '--repo', repo, '--out', out, '--bogus', 'value'],
      { encoding: 'utf8' },
    )

    expect(status).toBe(1)
    expect(stderr).toContain('unknown option: --bogus')
    expect(existsSync(out)).toBe(false)
  })

  it('prints its guide for --help instead of running the script', () => {
    const { status, stdout } = spawnSync(process.execPath, [bin, 'review-bundle', '--help'], { encoding: 'utf8' })

    expect(status).toBe(0)
    expect(stdout).toContain('bernard review-bundle [--scope <scope>]')
  })
})
