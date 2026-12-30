import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/checks/dependency-reports.mjs')
const FEATURE_BRANCH = 'feat/expense-reports-summary'
const REPORT_DIR = '/home/coder/app/docs/features/expense-reports/.pipeline/04/report-2'

let dir: string

const ticketsEvent = (tickets: { id: string; dependsOn: string[] }[]) => ({ type: 'tickets', tickets })

const TICKETS = ticketsEvent([
  { id: '01', dependsOn: [] },
  { id: '04', dependsOn: ['01'] },
  { id: '05', dependsOn: ['04'] },
])

const MIXED = ticketsEvent([
  { id: '01', dependsOn: [] },
  { id: '04', dependsOn: [] },
  { id: '05', dependsOn: ['01', '04'] },
])

const reportEnd = (attempt: number, { result = 'passed', step = 'report' } = {}) => ({
  type: 'step.end',
  step,
  ticket: '04',
  attempt,
  outcome: { result, decisions: [] },
})

const done = (ticket: string) => ({ type: 'ticket.done', ticket })

const firstStep = (request: Record<string, unknown>) => ({
  type: 'step.start',
  step: 'implement',
  ticket: '05',
  attempt: 1,
  request: { ticket: '05', baseBranch: FEATURE_BRANCH, featureBranch: FEATURE_BRANCH, ...request },
})

const READ = firstStep({ reports: [{ ticket: '04', step: 'report', handoffDir: REPORT_DIR }] })
const REPORTED = [TICKETS, done('01'), reportEnd(1, { result: 'failed' }), reportEnd(2), done('04')]

const checkReports = (name: string, events: object[]) => {
  const folder = join(dir, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'run.json'), JSON.stringify({ feature: 'expense-reports' }))
  writeFileSync(join(folder, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''))
  return spawnSync('node', [SCRIPT, folder], { encoding: 'utf8' })
}

beforeAll(() => {
  dir = tempFolder('demo-dependency-reports-')
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the replay's check of the reports a dependent reads", () => {
  it("accepts a dependent that started after the spike's DONE, from the feature's branch, with its last passed report", () => {
    const result = checkReports('good', [...REPORTED, READ])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toBe("✓ ticket 05: read the report of 04, from the feature's branch, once it was DONE\n")
  })

  it('accepts the report step of a segment, named after its last part', () => {
    const result = checkReports('segment', [
      TICKETS,
      done('01'),
      reportEnd(1, { step: 'ticket-report--report' }),
      done('04'),
      firstStep({
        reports: [
          {
            ticket: '04',
            step: 'ticket-report--report',
            handoffDir: 'docs/features/expense-reports/.pipeline/04/ticket-report--report-1',
          },
        ],
      }),
    ])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('refuses a run where no ticket depends on a ticket that ended on report', () => {
    const result = checkReports('no-dependent', [
      ticketsEvent([
        { id: '04', dependsOn: [] },
        { id: '05', dependsOn: [] },
      ]),
      reportEnd(1),
      done('04'),
      READ,
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ no ticket depends on a ticket that ended on report\n')
  })

  it('refuses a run whose spike never passed its report', () => {
    const result = checkReports('no-report', [TICKETS, done('01'), reportEnd(1, { result: 'failed' }), READ])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ no ticket depends on a ticket that ended on report\n')
  })

  it('refuses a dependent that started no step', () => {
    const result = checkReports('not-started', REPORTED)
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ ticket 05: no step started\n')
  })

  it('refuses a dependent that started before the report of the spike passed', () => {
    const result = checkReports('early', [TICKETS, done('01'), READ, reportEnd(2), done('04')])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ ticket 05: implement started before the DONE of 04\n')
  })

  it('refuses a dependent whose merge dependency never reached DONE', () => {
    const result = checkReports('never-done', [MIXED, reportEnd(2), done('04'), READ])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ ticket 05: implement started before the DONE of 01\n')
  })

  it("refuses a dependent that started from a ticket's branch", () => {
    const result = checkReports('stacked', [
      ...REPORTED,
      firstStep({
        baseBranch: 'feat/expense-reports.04',
        reports: [{ ticket: '04', step: 'report', handoffDir: REPORT_DIR }],
      }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      `✗ ticket 05: implement started from feat/expense-reports.04, not the feature's branch ${FEATURE_BRANCH}\n`,
    )
  })

  it('refuses a dependent whose request names no feature branch', () => {
    const result = checkReports('no-feature-branch', [
      ...REPORTED,
      firstStep({ featureBranch: undefined, reports: [{ ticket: '04', step: 'report', handoffDir: REPORT_DIR }] }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`✗ ticket 05: implement started from ${FEATURE_BRANCH}, not the feature's branch`)
  })

  it('refuses a dependent that got no reports', () => {
    const result = checkReports('no-reports', [...REPORTED, firstStep({})])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ ticket 05: implement got reports [], not those of 04 report #2\n')
  })

  it("refuses a dependent that got the failed attempt's folder", () => {
    const result = checkReports('failed-attempt', [
      ...REPORTED,
      firstStep({
        reports: [{ ticket: '04', step: 'report', handoffDir: 'docs/features/expense-reports/.pipeline/04/report-1' }],
      }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ ticket 05: implement got reports')
    expect(result.stderr).toContain('not those of 04 report #2')
  })

  it.each([
    ['refuses a report with no handoffDir', { ticket: '04', step: 'report' }],
    ['refuses the report of another step', { ticket: '04', step: 'measure', handoffDir: REPORT_DIR }],
    ['refuses the report of another ticket', { ticket: '01', step: 'report', handoffDir: REPORT_DIR }],
  ])('%s', (title, report) => {
    const result = checkReports(title, [...REPORTED, firstStep({ reports: [report] })])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('not those of 04 report #2')
  })

  it("accepts a dependent that started once the spike's report passed, before the pulse traced its DONE", () => {
    const result = checkReports('before-pulse', [TICKETS, done('01'), reportEnd(2), READ, done('04')])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('accepts a dependent of a merge ticket and a report ticket that read only the report', () => {
    const result = checkReports('mixed', [MIXED, ...REPORTED, READ])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toBe("✓ ticket 05: read the report of 04, from the feature's branch, once it was DONE\n")
  })

  it('refuses a dependent that started before the DONE of a merge ticket that finished later', () => {
    const result = checkReports('early-merge', [MIXED, reportEnd(2), done('04'), READ, done('01')])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('✗ ticket 05: implement started before the DONE of 01\n')
  })

  it('refuses a dependent that got a report more than those of its dependencies', () => {
    const result = checkReports('extra', [
      ...REPORTED,
      firstStep({
        reports: [
          { ticket: '04', step: 'report', handoffDir: REPORT_DIR },
          { ticket: '01', step: 'report', handoffDir: REPORT_DIR },
        ],
      }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('not those of 04 report #2')
  })

  it("ignores a dependent's later steps", () => {
    const result = checkReports('later', [...REPORTED, READ, { ...firstStep({}), step: 'validate' }])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('refuses to run without a run directory', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: dependency-reports.mjs <run directory>')
  })
})
