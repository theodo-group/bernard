import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runReviewBundle } from './review-bundle.ts'

function repoWithAChange(): string {
  const repo = mkdtempSync(join(tmpdir(), 'factory-review-bundle-'))
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args])
  git('init', '-q')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 1\n')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'start')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 2\n')
  return repo
}

describe('bernard review-bundle', () => {
  it("runs the package's bundle script with the arguments given, and exits 0 once written", () => {
    const repo = repoWithAChange()
    const out = join(repo, 'tmp/review.bundle.md')

    const code = runReviewBundle(['--repo', repo, '--out', out])

    expect(code).toBe(0)
    expect(readFileSync(out, 'utf8')).toContain('> 1 | export const a = 2')
  })

  it("exits with the script's code when it refuses its arguments", () => {
    const repo = repoWithAChange()
    const out = join(repo, 'tmp/review.bundle.md')

    const code = runReviewBundle(['--repo', repo, '--out', out, '--bogus', 'value'])

    expect(code).toBe(1)
    expect(existsSync(out)).toBe(false)
  })
})
