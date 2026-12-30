import { ActorId } from '@bernard/contracts/actor-id'
import { StepId } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RecordReads } from '#cli/records/port.ts'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { withTicketsHandoff } from './tickets-handoff.ts'

const unused = () => Promise.reject(new Error('not used here'))

const HANDOFF = '{"tickets":[{"id":"01","dependsOn":[]}],"risk":"the export is slow"}\n'

const ticketsLine = (attempt: number, result: 'passed' | 'failed') =>
  JSON.stringify({
    kind: 'result',
    step: 'tickets',
    attempt,
    outcome: {
      result,
      decisions: [],
      ...(result === 'passed' && { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }),
    },
  })

const START = JSON.stringify({ kind: 'start', name: 'default', pipeline: {} })

/** The records of feature `invoices`, whose `tickets` attempts wrote the handoffs `handoffs` holds by attempt. */
function records(log: string | undefined, handoffs: Record<number, string> = {}) {
  const reads: { step: string; attempt: number }[] = []
  const reader: Pick<RecordReads, 'read' | 'readAttempt'> = {
    read: async ({ ticket }) => (ticket === undefined ? log : undefined),
    readAttempt: async ({ step, attempt }) => {
      reads.push({ step, attempt })
      return handoffs[attempt] ?? ''
    },
  }
  return { reader, reads }
}

/** A runner that keeps the requests it ran or rejoined, and the files it placed. */
function recordingRunner() {
  const ran: StepRequest[] = []
  const placed: { checkout: unknown; path: string; content: string }[] = []
  const runner: Runner = {
    run: async (request) => {
      ran.push(request)
      return { outcome: { result: 'passed', decisions: [] } }
    },
    rejoin: async (request) => {
      ran.push(request)
      return { outcome: { result: 'passed', decisions: [] } }
    },
    placeFile: async (checkout, file) => {
      placed.push({ checkout, ...file })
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

const DIR = 'docs/features/invoices/.pipeline/feature/tickets-2'

describe('a ticket’s step given the handoff of its tickets attempt', () => {
  const log = [START, ticketsLine(1, 'failed'), ticketsLine(2, 'passed'), ticketsLine(3, 'failed')].join('\n')

  it('runs with the folder of the copy of the last passed tickets attempt’s handoff', async () => {
    const { runner, ran } = recordingRunner()
    const { reader, reads } = records(log, { 2: HANDOFF, 3: '{"other":true}\n' })

    await withTicketsHandoff(runner, { features: 'docs/features', records: reader }).run(aStepRequest())

    expect(reads).toEqual([{ step: 'tickets', attempt: 2 }])
    expect(ran).toEqual([{ ...aStepRequest(), ticketsHandoffDir: DIR }])
  })

  it('places the handoff unchanged in the ticket’s working copy, before the step runs', async () => {
    const { runner, placed, ran } = recordingRunner()
    const placedBeforeRun: number[] = []
    const run = runner.run
    runner.run = async (request, options) => {
      placedBeforeRun.push(placed.length)
      return run(request, options)
    }

    await withTicketsHandoff(runner, {
      features: 'docs/features',
      records: records(log, { 2: HANDOFF }).reader,
    }).run(aStepRequest())

    expect(placed).toEqual([{ checkout: workingCopyOf(aStepRequest()), path: `${DIR}/handoff.json`, content: HANDOFF }])
    expect(placedBeforeRun).toEqual([1])
    expect(ran).toHaveLength(1)
  })

  it('places the handoff again when the step is rejoined', async () => {
    const { runner, placed, ran } = recordingRunner()

    await withTicketsHandoff(runner, {
      features: 'docs/features',
      records: records(log, { 2: HANDOFF }).reader,
    }).rejoin(aStepRequest())

    expect(placed).toEqual([{ checkout: workingCopyOf(aStepRequest()), path: `${DIR}/handoff.json`, content: HANDOFF }])
    expect(ran).toEqual([{ ...aStepRequest(), ticketsHandoffDir: DIR }])
  })

  it('blocks the ticket, with no step started, when the handoff of its tickets attempt is not in the records', async () => {
    const { runner, ran, placed } = recordingRunner()

    const { outcome } = await withTicketsHandoff(runner, {
      features: 'docs/features',
      records: records(log).reader,
    }).run(aStepRequest())

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: `ticket 01 cannot start: the handoff of its tickets attempt #2 is not in the records (looked for ${DIR}/handoff.json)`,
    })
    expect(ran).toEqual([])
    expect(placed).toEqual([])
  })

  it('blocks the ticket when the feature’s record holds no passed tickets step', async () => {
    const { runner, ran } = recordingRunner()

    const { outcome } = await withTicketsHandoff(runner, {
      features: 'docs/features',
      records: records([START, ticketsLine(1, 'failed')].join('\n')).reader,
    }).rejoin(aStepRequest())

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: 'ticket 01 cannot start: the record of invoices holds no passed tickets step',
    })
    expect(ran).toEqual([])
  })

  it('blocks the ticket when the feature has no record', async () => {
    const { runner, ran, placed } = recordingRunner()

    const { outcome } = await withTicketsHandoff(runner, {
      features: 'docs/features',
      records: records(undefined).reader,
    }).run(aStepRequest())

    expect(outcome).toEqual({
      result: 'blocked',
      decisions: [],
      error: 'ticket 01 cannot start: the record of invoices holds no passed tickets step',
    })
    expect(ran).toEqual([])
    expect(placed).toEqual([])
  })

  it('gives the handoff it read earlier when the records cannot be read again', async () => {
    const { runner, ran, placed } = recordingRunner()
    const { reader } = records(log, { 2: HANDOFF })
    let reachable = true
    const flaky: typeof reader = {
      read: async (actorId) => (reachable ? reader.read(actorId) : Promise.reject(new Error('origin unreachable'))),
      readAttempt: async (ref) =>
        reachable ? reader.readAttempt(ref) : Promise.reject(new Error('origin unreachable')),
    }
    const handed = withTicketsHandoff(runner, { features: 'docs/features', records: flaky })
    await handed.run(aStepRequest())
    reachable = false

    const { outcome } = await handed.run(aStepRequest())

    expect(outcome).toEqual({ result: 'passed', decisions: [] })
    expect(ran).toEqual([
      { ...aStepRequest(), ticketsHandoffDir: DIR },
      { ...aStepRequest(), ticketsHandoffDir: DIR },
    ])
    expect(placed.map((file) => file.content)).toEqual([HANDOFF, HANDOFF])
  })

  it('fails the step when the records cannot be read and no handoff was read before', async () => {
    const { runner, ran } = recordingRunner()
    const unreachable: Pick<RecordReads, 'read' | 'readAttempt'> = {
      read: () => Promise.reject(new Error('origin unreachable')),
      readAttempt: unused,
    }

    const run = withTicketsHandoff(runner, { features: 'docs/features', records: unreachable }).run(aStepRequest())

    await expect(run).rejects.toThrow('origin unreachable')
    expect(ran).toEqual([])
  })

  it('passes a feature’s own step untouched, reading no record', async () => {
    const { runner, ran, placed } = recordingRunner()
    const featureStep = aStepRequest({
      ref: anAttemptRef({ actorId: new ActorId(id.FEATURE), step: StepId.parse('plan') }),
    })
    const { reader, reads } = records(undefined)

    await withTicketsHandoff(runner, { features: 'docs/features', records: reader }).run(featureStep)

    expect(ran).toEqual([featureStep])
    expect(ran[0]).not.toHaveProperty('ticketsHandoffDir')
    expect(placed).toEqual([])
    expect(reads).toEqual([])
  })
})
