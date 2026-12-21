import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../demo/scripts/report.mjs')

const START = {
  at: '2026-11-26T11:26:40.151Z',
  type: 'step.start',
  where: 'expense-reports-01',
  attemptId: 'expense-reports-01/07-validate-3',
  model: 'haiku',
  supervisor: 'none',
  step: 'validate',
  ticket: '01',
  attempt: 3,
}
const END = {
  at: '2026-11-26T11:28:01.835Z',
  type: 'step.end',
  where: 'expense-reports-01',
  outcome: {
    result: 'failed',
    failureClass: 'acceptance-gap',
    error: 'acceptance-gap: src/expenses/rules.ts:86: blank label uses JS trim',
    openQuestions: [],
  },
  usage: { inputTokens: 243620, outputTokens: 17210, costUsd: 0.018, durationMs: 81622 },
  model: 'haiku',
  step: 'validate',
  ticket: '01',
  attempt: 3,
}
const MEASURED_START = {
  ...START,
  at: '2026-11-26T11:26:41.000Z',
  where: 'expense-reports-02',
  attemptId: 'expense-reports-02/07-validate-1',
  ticket: '02',
  attempt: 1,
}
const MACHINE = { runner: 'coder', platform: 'linux', method: 'pss-smaps' }
const MEASURED_END = {
  ...END,
  at: '2026-11-26T11:28:02.000Z',
  where: 'expense-reports-02',
  outcome: { result: 'passed', openQuestions: [] },
  usage: { durationMs: 60000, cpuMs: 12400, peakMemoryBytes: 734003200, machine: MACHINE },
  ticket: '02',
  attempt: 1,
}
const LIGHTER_END = {
  ...MEASURED_END,
  at: '2026-11-26T11:28:03.000Z',
  usage: { durationMs: 30000, cpuMs: 2600, peakMemoryBytes: 209715200, machine: MACHINE },
  attempt: 2,
}
const STALLED = {
  at: '2026-11-26T11:28:05.950Z',
  type: 'run.end',
  status: 'stalled',
  waiting: ['ticket 01  validate waiting for a retry'],
  done: [],
}

let dir: string
let summary: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'demo-report-'))
  const run = join(dir, 'run')
  mkdirSync(run)
  writeFileSync(
    join(run, 'run.json'),
    JSON.stringify({ feature: 'expense-reports', command: 'run', startedAt: '2026-11-26T11:20:06.856Z' }),
  )
  writeFileSync(
    join(run, 'events.jsonl'),
    `${[START, END, MEASURED_START, MEASURED_END, LIGHTER_END, STALLED].map((e) => JSON.stringify(e)).join('\n')}\n`,
  )
  const app = join(dir, 'app')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: app })
  mkdirSync(app)
  git('init', '-q', '-b', 'main')
  git('-c', 'user.name=Demo', '-c', 'user.email=demo@factory-demo.local', 'commit', '-q', '--allow-empty', '-m', 'app')
  git('clone', '-q', '--bare', '.', join(dir, 'app.git'))
  execFileSync('node', [SCRIPT, run, join(dir, 'app.git')])
  summary = readFileSync(join(run, 'summary.md'), 'utf8')
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the demo's run report", () => {
  it('reports a stalled run with what it waits on', () => {
    expect(summary).toContain('- Status: **stalled**, waiting on: ticket 01  validate waiting for a retry')
  })

  it("links each attempt to its log in the run's attempts", () => {
    expect(summary).toContain(
      '| 01 | validate #3 | failed | acceptance-gap: acceptance-gap: src/expenses/rules.ts:86: blank label uses JS trim | 1.4 min | 261k tok, $0.02 | attempts/expense-reports-01/07-validate-3.log |',
    )
  })

  it("shows an attempt's CPU time and peak memory beside its duration", () => {
    expect(summary).toContain(
      '| 02 | validate #1 | passed |  | 1.0 min | 12.4 s CPU, 700 MB peak | attempts/expense-reports-02/07-validate-1.log |',
    )
  })

  it('sums the CPU time of the attempts and keeps the highest peak of memory of one, never their sum', () => {
    expect(summary).toContain('- Sessions: 2.9 min, 261k tok, $0.02, 15.0 s CPU, 700 MB peak\n')
  })
})
