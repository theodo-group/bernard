import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/tickets-handoff.mjs')
const SHARED_RISK = join(import.meta.dirname, '../../../../../demo/app/.factory/scripts/shared-risk.mjs')
const FOLDER = 'docs/features/expense-reports/.pipeline/feature/tickets-2'
const RISK = 'the totals of a report'

// biome-ignore lint/style/noProcessEnv: the script's shebang finds node on the machine's PATH
const { PATH = '' } = process.env

let dir: string

const ticketsEnd = (
  attempt: number,
  { result, handoff, tickets = ['01', '02'] }: { result: string; handoff: Record<string, unknown>; tickets?: string[] },
) => ({
  type: 'step.end',
  step: 'tickets',
  attempt,
  outcome: { result, openQuestions: [], tickets: tickets.map((id) => ({ id, title: `Ticket ${id}`, dependsOn: [] })) },
  handoff,
})

const firstStep = (ticket: string, ticketsHandoffDir?: string) => ({
  type: 'step.start',
  step: 'shared-risk',
  ticket,
  attempt: 1,
  request: { ticket, ...(ticketsHandoffDir !== undefined && { ticketsHandoffDir }) },
})

const firstStepEnd = (ticket: string, { result, sharedRisk }: { result: string; sharedRisk?: string }) => ({
  type: 'step.end',
  step: 'shared-risk',
  ticket,
  attempt: 1,
  request: { ticket, ticketsHandoffDir: FOLDER },
  outcome: { result, openQuestions: [] },
  ...(sharedRisk !== undefined && { handoff: { sharedRisk } }),
})

const readFirst = (ticket: string, sharedRisk = RISK) => [
  firstStep(ticket, FOLDER),
  firstStepEnd(ticket, { result: 'passed', sharedRisk }),
]

const checkTicketsHandoff = (name: string, events: object[]) => {
  const folder = join(dir, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'run.json'), JSON.stringify({ feature: 'expense-reports' }))
  writeFileSync(join(folder, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''))
  return spawnSync('node', [SCRIPT, folder], { encoding: 'utf8' })
}

/** Runs the app's `shared-risk` script in a working copy of its own, the copy holding `copy` when given. */
const readSharedRisk = (name: string, { ticketsHandoffDir, copy }: { ticketsHandoffDir?: string; copy?: object }) => {
  const workingCopy = join(dir, name)
  const handoffDir = join(workingCopy, 'handoff')
  mkdirSync(handoffDir, { recursive: true })
  if (copy !== undefined) {
    mkdirSync(join(workingCopy, FOLDER), { recursive: true })
    writeFileSync(join(workingCopy, FOLDER, 'handoff.json'), JSON.stringify(copy))
  }
  const request = join(workingCopy, 'request.json')
  writeFileSync(
    request,
    JSON.stringify({ ticket: '01', ...(ticketsHandoffDir !== undefined && { ticketsHandoffDir }) }),
  )
  const run = spawnSync(SHARED_RISK, [], {
    cwd: workingCopy,
    encoding: 'utf8',
    env: { PATH, BERNARD_REQUEST: request, BERNARD_HANDOFF_DIR: handoffDir },
  })
  const resultFile = join(handoffDir, 'result.json')
  return { ...run, result: existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, 'utf8')) : undefined }
}

const PASSED = [
  ticketsEnd(1, { result: 'failed', handoff: { sharedRisk: 'from the failed attempt' } }),
  ticketsEnd(2, { result: 'passed', handoff: { sharedRisk: RISK }, tickets: ['01'] }),
]

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'demo-tickets-handoff-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the replay's check of the tickets handoff each ticket read", () => {
  it("accepts a run where every ticket's first step read the passed tickets attempt's sharedRisk from its copy", () => {
    const result = checkTicketsHandoff('good', [
      ticketsEnd(2, { result: 'passed', handoff: { sharedRisk: RISK } }),
      ...readFirst('01'),
      ...readFirst('02'),
    ])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('tickets #2 handed off sharedRisk: the totals of a report')
    expect(result.stdout).toContain(`✓ ticket 01: shared-risk read sharedRisk from ${FOLDER}/handoff.json`)
    expect(result.stdout).toContain(`✓ ticket 02: shared-risk read sharedRisk from ${FOLDER}/handoff.json`)
  })

  it("ignores a ticket's later steps, whatever folder they name", () => {
    const result = checkTicketsHandoff('later', [...PASSED, ...readFirst('01'), firstStep('01', 'elsewhere')])
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('refuses a ticket the tickets attempt returned that started no step', () => {
    const result = checkTicketsHandoff('blocked-before-start', [
      ticketsEnd(2, { result: 'passed', handoff: { sharedRisk: RISK } }),
      ...readFirst('01'),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ ticket 02: no step started')
    expect(result.stdout).toContain('✓ ticket 01')
  })

  it('refuses to run without a run directory', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: tickets-handoff.mjs <run directory>')
  })

  it("refuses a ticket whose first step read another sharedRisk from the folder than the tickets attempt's", () => {
    const result = checkTicketsHandoff('other-risk', [...PASSED, ...readFirst('01', 'from the failed attempt')])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      `✗ ticket 01: shared-risk read sharedRisk from the failed attempt from ${FOLDER}/handoff.json, not: the totals of a report`,
    )
  })

  it('refuses a ticket whose first step named the folder but handed off no sharedRisk', () => {
    const result = checkTicketsHandoff('no-read', [
      ...PASSED,
      firstStep('01', FOLDER),
      firstStepEnd('01', { result: 'passed' }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      `✗ ticket 01: shared-risk read sharedRisk none from ${FOLDER}/handoff.json, not: the totals of a report`,
    )
  })

  it('refuses a ticket whose first step failed reading the copy', () => {
    const result = checkTicketsHandoff('missing-copy', [
      ...PASSED,
      firstStep('01', FOLDER),
      firstStepEnd('01', { result: 'failed' }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`✗ ticket 01: shared-risk did not pass reading ${FOLDER}/handoff.json`)
  })

  it('refuses a ticket whose first step never ended', () => {
    const result = checkTicketsHandoff('no-end', [...PASSED, firstStep('01', FOLDER)])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`✗ ticket 01: shared-risk did not pass reading ${FOLDER}/handoff.json`)
  })

  it("refuses a ticket whose first step got the failed tickets attempt's folder", () => {
    const result = checkTicketsHandoff('failed-attempt', [
      ...PASSED,
      firstStep('01', 'docs/features/expense-reports/.pipeline/feature/tickets-1'),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      '✗ ticket 01: shared-risk got docs/features/expense-reports/.pipeline/feature/tickets-1',
    )
  })

  it('refuses a ticket whose first step got no folder', () => {
    const result = checkTicketsHandoff('none', [...PASSED, firstStep('01')])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ ticket 01: shared-risk got no ticketsHandoffDir')
  })

  it('refuses a tickets handoff without sharedRisk', () => {
    const result = checkTicketsHandoff('no-risk', [
      ticketsEnd(1, { result: 'passed', handoff: { summary: 'done' } }),
      ...readFirst('01'),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ tickets #1 handed off no sharedRisk')
  })

  it('refuses a run with no passed tickets step', () => {
    const result = checkTicketsHandoff('no-tickets', [
      ticketsEnd(1, { result: 'failed', handoff: {} }),
      ...readFirst('01'),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ no passed tickets step in the trace')
  })

  it('refuses a passed tickets step that returned no tickets', () => {
    const result = checkTicketsHandoff('no-ticket', [
      ticketsEnd(1, { result: 'passed', handoff: { sharedRisk: RISK }, tickets: [] }),
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ tickets #1 returned no tickets')
  })
})

describe("the app's shared-risk step, a ticket's first step", () => {
  it('hands off the sharedRisk of the copy in its ticketsHandoffDir', () => {
    const run = readSharedRisk('read', { ticketsHandoffDir: FOLDER, copy: { summary: 'split', sharedRisk: RISK } })
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    expect(run.result).toEqual({ handoff: { sharedRisk: 'the totals of a report' } })
    expect(run.stdout).toBe('ticket 01 keeps in mind: the totals of a report\n')
  })

  it('fails when the request names no ticketsHandoffDir', () => {
    const run = readSharedRisk('no-dir', { copy: { sharedRisk: RISK } })
    expect(run.status).toBe(1)
    expect(run.stderr).toBe('ticket 01: the request names no ticketsHandoffDir\n')
    expect(run.result).toBeUndefined()
  })

  it('fails when the folder holds no copy', () => {
    const run = readSharedRisk('no-copy', { ticketsHandoffDir: FOLDER })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain(`${FOLDER}/handoff.json`)
    expect(run.result).toBeUndefined()
  })

  it('fails when the copy holds no sharedRisk', () => {
    const run = readSharedRisk('no-risk', { ticketsHandoffDir: FOLDER, copy: { summary: 'split', sharedRisk: ' ' } })
    expect(run.status).toBe(1)
    expect(run.stderr).toBe(`ticket 01: ${FOLDER}/handoff.json holds no sharedRisk\n`)
    expect(run.result).toBeUndefined()
  })
})
