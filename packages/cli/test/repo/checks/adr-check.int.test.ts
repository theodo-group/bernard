import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished } from 'vitest'

const CHECK = join(import.meta.dirname, '../../../../../scripts/checks/adrs.ts')

const checkAdr = (adr: string, { accepted }: { accepted?: string } = {}) => {
  const dir = tempFolder('adr-check-')
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'docs/adr'), { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir })
  const write = (text: string) => writeFileSync(join(dir, 'docs/adr/0001-a-decision.md'), text)
  git('init', '-q')
  if (accepted !== undefined) {
    write(accepted)
    git('add', '.')
  }
  git('commit', '-q', '--allow-empty', '-m', 'docs(adr): start')
  write(adr)
  git('add', '.')
  return spawnSync('node', [CHECK, 'HEAD'], { cwd: dir, encoding: 'utf8' })
}

const anAdr = ({ heading = '# A decision', status }: { heading?: string; status: string }) =>
  `${heading}\n\n${status}\n\n## Context\n\nADR-0001 decides.\n`

describe('the ADR check', () => {
  it('accepts an accepted ADR whose status is its date', () => {
    const { status, stdout } = checkAdr(anAdr({ status: 'Accepted · 2026-11-25' }))

    expect(status).toBe(0)
    expect(stdout).toBe(
      '✓ 1 ADRs, numbered from 0001 with no gap and no duplicate, none Proposed, every accepted one as it was, and every ADR cited exists\n',
    )
  })

  it('rejects a status that names the ticket that builds the decision', () => {
    const { status, stderr } = checkAdr(anAdr({ status: 'Accepted · 2026-11-25 · to build in #446' }))

    expect(status).toBe(1)
    expect(stderr).toBe(
      '✗ docs/adr/0001-a-decision.md: line 3 is the status, "Accepted · YYYY-MM-DD" or "Superseded by ADR-NNNN · YYYY-MM-DD", not "Accepted · 2026-11-25 · to build in #446"\n',
    )
  })

  it('rejects a status that lists the ADRs that amend the decision', () => {
    const { status, stderr } = checkAdr(anAdr({ status: 'Accepted, amended by ADR-0001 · 2026-11-25' }))

    expect(status).toBe(1)
    expect(stderr).toBe(
      '✗ docs/adr/0001-a-decision.md: line 3 is the status, "Accepted · YYYY-MM-DD" or "Superseded by ADR-NNNN · YYYY-MM-DD", not "Accepted, amended by ADR-0001 · 2026-11-25"\n',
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

  it('rejects an edit of an accepted ADR', () => {
    const accepted = anAdr({ status: 'Accepted · 2026-11-25' })

    const { status, stderr } = checkAdr(accepted.replace('decides', 'decided'), { accepted })

    expect(status).toBe(1)
    expect(stderr).toContain(
      'docs/adr/0001-a-decision.md: an accepted ADR is never edited, but for its status on line 3',
    )
  })

  it.each([
    {
      edit: 'the status of an accepted ADR',
      before: 'Accepted · 2026-11-25',
      after: 'Superseded by ADR-0001 · 2026-12-01',
    },
    { edit: 'a Proposed ADR as it is accepted', before: 'Proposed · 2026-11-25', after: 'Accepted · 2026-11-26' },
  ])('lets a change edit $edit', ({ before, after }) => {
    const { status } = checkAdr(anAdr({ status: after }), { accepted: anAdr({ status: before }) })

    expect(status).toBe(0)
  })
})
