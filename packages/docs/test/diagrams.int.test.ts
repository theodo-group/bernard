import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '..', '..', '..')

const failureOf = (args: string[]) => spawnSync('node', args, { encoding: 'utf8' })

describe('the committed diagrams, checked by the CLI', () => {
  it('pass the check, and fail it once an SVG differs', () => {
    const draw = join(repo, 'packages', 'docs', 'diagrams', 'draw.ts')
    execFileSync('node', [draw, '--check'])
    const copy = mkdtempSync(join(tmpdir(), 'assets-'))
    cpSync(join(repo, 'docs', 'assets'), copy, { recursive: true })
    execFileSync('node', [draw, '--check', '--dir', copy])
    appendFileSync(join(copy, 'sync-dark.svg'), ' ')
    const failure = failureOf([draw, '--check', '--dir', copy])
    expect(failure.status).toBe(1)
    expect(failure.stderr).toContain('docs/assets/sync-dark.svg')
  })

  it('refuse --dir with no directory', () => {
    const draw = join(repo, 'packages', 'docs', 'diagrams', 'draw.ts')
    const result = failureOf([draw, '--check', '--dir'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('--dir needs a directory')
  })
})
