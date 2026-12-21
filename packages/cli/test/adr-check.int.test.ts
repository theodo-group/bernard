import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

const CHECK = join(import.meta.dirname, '../../../scripts/check-adrs.ts')

const checkAdr = (adr: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'adr-check-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'docs/adr'), { recursive: true })
  writeFileSync(join(dir, 'docs/adr/0001-a-decision.md'), adr)
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['add', '.'], { cwd: dir })
  return spawnSync('node', [CHECK], { cwd: dir, encoding: 'utf8' })
}

const anAdr = ({ heading = '# A decision', status }: { heading?: string; status: string }) =>
  `${heading}\n\n${status}\n\n## Context\n\nADR-0001 decides.\n`

describe('the ADR check', () => {
  it('accepts an accepted ADR whose status is its date', () => {
    const { status, stdout } = checkAdr(anAdr({ status: 'Accepted · 2026-11-25' }))

    expect(status).toBe(0)
    expect(stdout).toBe(
      '✓ 1 ADRs, numbered from 0001 with no gap and no duplicate, none Proposed, and every ADR cited exists\n',
    )
  })

  it('rejects a status that names the ticket that builds the decision', () => {
    const { status, stderr } = checkAdr(anAdr({ status: 'Accepted · 2026-11-25 · to build in #446' }))

    expect(status).toBe(1)
    expect(stderr).toBe(
      '✗ docs/adr/0001-a-decision.md: line 3 is the status, "Accepted · YYYY-MM-DD" or "Superseded by ADR-NNNN · YYYY-MM-DD", not "Accepted · 2026-11-25 · to build in #446"\n',
    )
  })

  it('rejects a malformed status line', () => {
    const { status, stderr } = checkAdr(anAdr({ status: 'Accepted on 2026-11-25' }))

    expect(status).toBe(1)
    expect(stderr).toBe(
      '✗ docs/adr/0001-a-decision.md: line 3 is the status, "Accepted · YYYY-MM-DD" or "Superseded by ADR-NNNN · YYYY-MM-DD", not "Accepted on 2026-11-25"\n',
    )
  })

  it('rejects an ADR with no title on its first line', () => {
    const { status, stderr } = checkAdr(anAdr({ heading: 'A decision', status: 'Accepted · 2026-11-25' }))

    expect(status).toBe(1)
    expect(stderr).toBe('✗ docs/adr/0001-a-decision.md: line 1 is the title, "# …"\n')
  })
})
