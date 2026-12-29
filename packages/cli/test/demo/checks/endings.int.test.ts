import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/checks/endings.mjs')

let dir: string

const passed = (where: string, step: string) => ({
  type: 'step.end',
  where,
  step,
  attempt: 1,
  outcome: { result: 'passed', decisions: [] },
})

const MERGED = passed('expense-reports-01', 'merge--land')
const REPORTED = passed('expense-reports-04', 'report')
const FEATURE_READY = passed('expense-reports-plan', 'ready-for-review--publish')

const checkEndings = (name: string, events: object[]) => {
  const folder = join(dir, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''))
  return spawnSync('node', [SCRIPT, folder], { encoding: 'utf8' })
}

beforeAll(() => {
  dir = tempFolder('demo-endings-')
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the replay's check of the endings", () => {
  it('accepts tickets that end on merge and on report, and a downstream that ends on ready-for-review', () => {
    const result = checkEndings('good', [MERGED, REPORTED, FEATURE_READY])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toBe(
      [
        '✓ a ticket ends on merge: its `merge--land` landed the branch: expense-reports-01',
        '✓ a ticket ends on report: its `report` landed no code: expense-reports-04',
        "✓ the feature's downstream ends on ready-for-review, once every ticket is done: expense-reports-plan",
        '✓ no ticket ends on ready-for-review',
        '',
      ].join('\n'),
    )
  })

  it('accepts a ticket whose ready-for-review comes before its merge', () => {
    const result = checkEndings('ready-then-merge', [
      passed('expense-reports-02', 'ready-for-review--publish'),
      passed('expense-reports-02', 'merge--land'),
      REPORTED,
      FEATURE_READY,
    ])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('✓ a ticket ends on merge: its `merge--land` landed the branch: expense-reports-02')
  })

  it('refuses a ticket whose last passed step is ready-for-review', () => {
    const result = checkEndings('ticket-ready', [
      MERGED,
      REPORTED,
      passed('expense-reports-02', 'ready-for-review--publish'),
      FEATURE_READY,
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      '✗ a ticket ended on ready-for-review, which only a feature ends on: expense-reports-02\n',
    )
  })

  it('refuses a run with no ticket that ended on merge', () => {
    const result = checkEndings('no-merge', [REPORTED, FEATURE_READY])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      '✗ a ticket ends on merge: its `merge--land` landed the branch: no such step passed in the trace\n',
    )
  })

  it('refuses a run with no ticket that ended on report', () => {
    const result = checkEndings('no-report', [MERGED, FEATURE_READY])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      '✗ a ticket ends on report: its `report` landed no code: no such step passed in the trace\n',
    )
  })

  it('refuses a run whose downstream did not end on ready-for-review', () => {
    const result = checkEndings('no-downstream', [MERGED, REPORTED])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      "✗ the feature's downstream ends on ready-for-review, once every ticket is done: no such step passed in the trace\n",
    )
  })

  it('counts only the steps that passed', () => {
    const result = checkEndings('failed', [
      { ...MERGED, outcome: { result: 'failed', decisions: [] } },
      REPORTED,
      FEATURE_READY,
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ a ticket ends on merge')
  })

  it('refuses to run without a run directory', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: endings.mjs <run directory>')
  })
})
