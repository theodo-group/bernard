import { StepId, TicketId } from '@bernard/contracts/ids'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { withDependencyReports } from './dependency-reports.ts'

const unused = () => Promise.reject(new Error('not used here'))

const SPIKE = TicketId.parse('04')
const NOTES = TicketId.parse('03')
const REPORT = StepId.parse('report')

const HANDOFF = '{"summary":"the index is needed on the invoices table"}\n'
const NOTES_HANDOFF = '{"summary":"the export reads the notes"}\n'

const resultLine = (step: string, { attempt, result }: { attempt: number; result: 'passed' | 'failed' }) =>
  JSON.stringify({ kind: 'result', step, attempt, outcome: { result, decisions: [] } })

function withReports(...tickets: TicketId[]): StepRequest {
  return aStepRequest({ reports: tickets.map((ticket) => ({ ticket, step: REPORT })) })
}

/** The records of feature `invoices`: each ticket's log, and the handoffs its attempts wrote, by `<step>-<attempt>`. */
function records(logs: Record<string, string>, handoffs: Record<string, Record<string, string>> = {}) {
  const reads: { owner: RecordOwner; step: string; attempt: number }[] = []
  const reader: Pick<RecordReads, 'read' | 'readAttempt'> = {
    read: async (owner) => (owner.ticket === undefined ? undefined : logs[owner.ticket]),
    readAttempt: async (owner, attempt) => {
      reads.push({ owner, ...attempt })
      return handoffs[owner.ticket ?? '']?.[`${attempt.step}-${attempt.attempt}`] ?? ''
    },
  }
  return { reader, reads }
}

/** A runner that keeps the requests it ran or rejoined, and the files it placed. */
function recordingRunner() {
  const ran: StepRequest[] = []
  const placed: { owner: unknown; path: string; content: string }[] = []
  const runner: Runner = {
    run: async (request) => {
      ran.push(request)
      return { outcome: { result: 'passed', decisions: [] } }
    },
    rejoin: async (request) => {
      ran.push(request)
      return { outcome: { result: 'passed', decisions: [] } }
    },
    placeFile: async (owner, file) => {
      placed.push({ owner, ...file })
    },
    prepare: unused,
    release: unused,
    park: unused,
    releaseFeature: unused,
    parkFeature: unused,
    packFiles: unused,
    publishDocuments: unused,
    readyWorkingCopy: unused,
    stopAttached: unused,
    readTicketFile: unused,
    discard: unused,
    restartFeature: unused,
    featureSlug: unused,
  }
  return { runner, ran, placed }
}

const SPIKE_DIR = 'docs/features/invoices/.pipeline/04/report-2'
const NOTES_DIR = 'docs/features/invoices/.pipeline/03/report-1'

const spikeLog = [
  resultLine('analyse', { attempt: 1, result: 'passed' }),
  resultLine('report', { attempt: 1, result: 'failed' }),
  resultLine('report', { attempt: 2, result: 'passed' }),
]
const LOGS = { [SPIKE]: spikeLog.join('\n'), [NOTES]: resultLine('report', { attempt: 1, result: 'passed' }) }
const HANDOFFS = {
  [SPIKE]: { 'report-1': '{"stale":true}\n', 'report-2': HANDOFF },
  [NOTES]: { 'report-1': NOTES_HANDOFF },
}

describe('a ticket’s step given the reports of the tickets it depends on', () => {
  it('runs with the folder of each copied report, the handoff of its last passed report attempt', async () => {
    const { runner, ran } = recordingRunner()
    const { reader, reads } = records(LOGS, HANDOFFS)

    await withDependencyReports(runner, { features: 'docs/features', records: reader }).run(withReports(SPIKE))

    expect(reads).toEqual([{ owner: { feature: 'invoices', ticket: SPIKE }, step: 'report', attempt: 2 }])
    expect(ran).toEqual([{ ...aStepRequest(), reports: [{ ticket: SPIKE, step: REPORT, handoffDir: SPIKE_DIR }] }])
  })

  it('places each report unchanged in the ticket’s working copy, before the step runs', async () => {
    const { runner, placed, ran } = recordingRunner()
    const placedBeforeRun: number[] = []
    const run = runner.run
    runner.run = async (request, options) => {
      placedBeforeRun.push(placed.length)
      return run(request, options)
    }

    await withDependencyReports(runner, {
      features: 'docs/features',
      records: records(LOGS, HANDOFFS).reader,
    }).run(withReports(NOTES, SPIKE))

    expect(placed).toEqual([
      { owner: withReports(NOTES, SPIKE), path: `${NOTES_DIR}/handoff.json`, content: NOTES_HANDOFF },
      { owner: withReports(NOTES, SPIKE), path: `${SPIKE_DIR}/handoff.json`, content: HANDOFF },
    ])
    expect(placedBeforeRun).toEqual([2])
    expect(ran[0]?.reports).toEqual([
      { ticket: NOTES, step: REPORT, handoffDir: NOTES_DIR },
      { ticket: SPIKE, step: REPORT, handoffDir: SPIKE_DIR },
    ])
  })

  it('places the reports again when the step is rejoined', async () => {
    const { runner, placed, ran } = recordingRunner()

    await withDependencyReports(runner, {
      features: 'docs/features',
      records: records(LOGS, HANDOFFS).reader,
    }).rejoin(withReports(SPIKE))

    expect(placed).toEqual([{ owner: withReports(SPIKE), path: `${SPIKE_DIR}/handoff.json`, content: HANDOFF }])
    expect(ran).toEqual([{ ...aStepRequest(), reports: [{ ticket: SPIKE, step: REPORT, handoffDir: SPIKE_DIR }] }])
  })

  it('blocks the step, with no step started and no report placed, when a dependency has no passed report', async () => {
    const { runner, ran, placed } = recordingRunner()
    const failedOnly = {
      ...LOGS,
      [SPIKE]: [
        resultLine('analyse', { attempt: 1, result: 'passed' }),
        resultLine('report', { attempt: 1, result: 'failed' }),
      ].join('\n'),
    }

    const { outcome } = await withDependencyReports(runner, {
      features: 'docs/features',
      records: records(failedOnly, HANDOFFS).reader,
    }).run(withReports(NOTES, SPIKE))

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: 'ticket 01 of invoices cannot start: ticket 04 has no passed report step in its record',
    })
    expect(ran).toEqual([])
    expect(placed).toEqual([])
  })

  it('blocks the step when a dependency has no record', async () => {
    const { runner, ran } = recordingRunner()

    const { outcome } = await withDependencyReports(runner, {
      features: 'docs/features',
      records: records({}).reader,
    }).rejoin(withReports(SPIKE))

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: 'ticket 01 of invoices cannot start: ticket 04 has no passed report step in its record',
    })
    expect(ran).toEqual([])
  })

  it('blocks the step when the handoff of the passed report is not in the records', async () => {
    const { runner, ran, placed } = recordingRunner()

    const { outcome } = await withDependencyReports(runner, {
      features: 'docs/features',
      records: records(LOGS).reader,
    }).run(withReports(SPIKE))

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: `ticket 01 of invoices cannot start: the handoff of report attempt #2 of ticket 04 is not in the records (looked for ${SPIKE_DIR}/handoff.json)`,
    })
    expect(ran).toEqual([])
    expect(placed).toEqual([])
  })

  it('gives the report it read earlier when the records cannot be read again', async () => {
    const { runner, ran, placed } = recordingRunner()
    const { reader } = records(LOGS, HANDOFFS)
    let reachable = true
    const flaky: typeof reader = {
      read: async (owner) => (reachable ? reader.read(owner) : Promise.reject(new Error('origin unreachable'))),
      readAttempt: async (owner, attempt) =>
        reachable ? reader.readAttempt(owner, attempt) : Promise.reject(new Error('origin unreachable')),
    }
    const reported = withDependencyReports(runner, { features: 'docs/features', records: flaky })
    await reported.run(withReports(SPIKE))
    reachable = false

    const { outcome } = await reported.run(withReports(SPIKE))

    expect(outcome).toEqual({ result: 'passed', decisions: [] })
    expect(ran.map((request) => request.reports)).toEqual([
      [{ ticket: SPIKE, step: REPORT, handoffDir: SPIKE_DIR }],
      [{ ticket: SPIKE, step: REPORT, handoffDir: SPIKE_DIR }],
    ])
    expect(placed.map((file) => file.content)).toEqual([HANDOFF, HANDOFF])
  })

  it('fails the step when the records cannot be read and the report was not read before', async () => {
    const { runner, ran } = recordingRunner()
    const unreachable: Pick<RecordReads, 'read' | 'readAttempt'> = {
      read: () => Promise.reject(new Error('origin unreachable')),
      readAttempt: unused,
    }

    const run = withDependencyReports(runner, { features: 'docs/features', records: unreachable }).run(
      withReports(SPIKE),
    )

    await expect(run).rejects.toThrow('origin unreachable')
    expect(ran).toEqual([])
  })

  it('passes a step without reports untouched, reading no record', async () => {
    const { runner, ran, placed } = recordingRunner()
    const { reader, reads } = records(LOGS, HANDOFFS)

    await withDependencyReports(runner, { features: 'docs/features', records: reader }).run(aStepRequest())

    expect(ran).toEqual([aStepRequest()])
    expect(ran[0]).not.toHaveProperty('reports')
    expect(placed).toEqual([])
    expect(reads).toEqual([])
  })
})
