import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { TicketId } from '@bernard/contracts/ids'
import { fakeRecords, fakeRunner, pendingRunner, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import type { StepRunner } from '#orchestrator/ports.ts'
import { RecordDivergence } from '#orchestrator/record/divergence.ts'
import { replayed, resumeFeature } from '#orchestrator/record/record.ts'
import { oneTicket, resumed, settle, startRecorded, ticketAt, tickets, until } from './helpers.ts'

const pipelineOf = (lanes: string[]) =>
  aPipeline({
    upstream: aLinearUpstream('plan'),
    maxCrashes: 1,
    delivery: {
      graphs: {
        default: {
          start: 'implement',
          steps: {
            implement: { prompt: 'implement', onPass: 'checks' },
            checks: { parallel: lanes, onPass: 'ship' },
            ...Object.fromEntries(lanes.map((lane) => [lane, { prompt: lane }])),
            ship: { prompt: 'ship', onPass: 'report' },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
      },
    },
  })

async function stoppedAt(
  lanes: string[],
  {
    script,
    runner = (base) => base,
    planned = oneTicket,
  }: { script: Record<string, Scripted[]>; runner?: (base: StepRunner) => StepRunner; planned?: typeof oneTicket },
) {
  const records = fakeRecords()
  const run = await startRecorded(pipelineOf(lanes), {
    runner: runner(fakeRunner({ ...planned, ...script }).runner),
    records,
  })
  return { records, run }
}

const lanesInOrder = (records: ReturnType<typeof fakeRecords>) =>
  records
    .lines('01')
    .filter((line) => line.kind === 'result' && ['validate', 'review'].includes(line.step))
    .map((line) => line.kind === 'result' && line.step)

const lateValidate = (base: StepRunner): StepRunner => {
  let reviewed = () => {}
  const reviewEnded = new Promise<void>((resolve) => {
    reviewed = resolve
  })
  return {
    run: async (request, options) => {
      if (request.ref.step === 'validate') {
        await reviewEnded
        await settle()
      }
      const ran = await base.run(request, options)
      if (request.ref.step === 'review') {
        reviewed()
      }
      return ran
    },
  }
}

describe('replaying the record of a parallel step', () => {
  it('replays the lines of lanes that ended out of their order, with no divergence', async () => {
    const { records, run } = await stoppedAt(['validate', 'review'], {
      script: { '01:ship': ['hang'] },
      runner: lateValidate,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'ship.running' })
    run.machine.stop()
    expect(lanesInOrder(records)).toEqual(['review', 'validate'])

    const { runner, calls } = fakeRunner({ ship: ['hang'] })
    const again = resumed(runner, { records })
    await replayed(again)

    expect(again.divergence()).toBeUndefined()
    expect(calls.map((call) => call.ref.step).filter((step) => step === 'validate' || step === 'review')).toEqual([])
  })

  it('stops on a lane whose requested attempt is missing while a later one is recorded', async () => {
    const { records, run } = await stoppedAt(['validate', 'review'], {
      script: { '01:validate': [new Error('the session died')], '01:ship': ['hang'] },
      runner: lateValidate,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'ship.running' })
    run.machine.stop()

    const recorded = records.records()
    const ticket = TicketId.parse('01')
    recorded.tickets[ticket] = (recorded.tickets[ticket] ?? []).filter(
      (line) => !(line.kind === 'crash' && line.step === 'validate'),
    )
    const again = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: fakeRunner().runner,
      append: records.append,
    })
    again.machine.start()
    await until(() => again.divergence() !== undefined)

    expect(again.divergence()).toBeInstanceOf(RecordDivergence)
    expect(again.divergence()?.message).toContain('holds the result of validate #2 where the machine runs validate #1')
  })

  it('resumes with a lane done, a lane running and a lane not started', async () => {
    const { records, run } = await stoppedAt(['validate', 'review', 'audit'], {
      script: { '01:review': ['hang'], '01:audit': ['hang'] },
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'checks' })
    await settle()
    run.machine.stop()

    const { runner, calls, rejoined } = fakeRunner({}, { rejoin: { audit: ['missing'] } })
    resumed(runner, { records })
    await until(() => calls.some((call) => call.ref.step === 'ship'))

    expect(rejoined.map((call) => `${call.ref.label}`).sort()).toEqual(['audit #1', 'review #1'])
    expect(
      calls
        .filter(
          (call) => call.ref.actorId.ticket !== undefined && call.ref.step !== 'ship' && call.ref.step !== 'report',
        )
        .map((call) => `${call.ref.label}`),
    ).toEqual(['audit #2'])
  })

  it('replays a parallel step whose first lane passed, second has no result and third crashed once', async () => {
    const { records, run } = await stoppedAt(['validate', 'review', 'audit'], {
      script: { '01:review': ['hang'], '01:audit': [new Error('the session died'), 'hang'] },
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'checks.audit.audit.running' })
    await settle()
    run.machine.stop()

    const { runner, calls, rejoined } = fakeRunner({}, { rejoin: { review: ['hang'], audit: ['hang'] } })
    const again = resumed(runner, { records })
    await until(() => rejoined.length === 2)
    await replayed(again)

    expect(again.divergence()).toBeUndefined()
    expect(calls).toEqual([])
    expect(rejoined.map((call) => `${call.ref.label}`).sort()).toEqual(['audit #2', 'review #1'])
  })

  it('parks a lane on the block recorded after the result of its sibling', async () => {
    const { records, run } = await stoppedAt(['validate', 'review'], { script: { '01:review': ['hang'] } })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'checks.review.review.running' })
    await settle()
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'block', reason: 'wait' } })
    await run.settled()
    run.machine.stop()
    expect(
      records
        .lines('01')
        .filter(
          (line) => line.kind === 'event' || (line.kind === 'result' && ['validate', 'review'].includes(line.step)),
        )
        .map((line) => (line.kind === 'result' ? line.step : line.kind)),
    ).toEqual(['validate', 'event'])

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })

    expect(again.divergence()).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('replays a retry of a blocked lane before the steps its sibling ran after it', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        segments: {
          'review-loop': {
            start: 'look',
            exits: ['ok'],
            steps: {
              look: { prompt: 'look', onPass: 'ok', onFail: 'fix', maxFailures: 1 },
              fix: { prompt: 'fix', onPass: 'look' },
            },
          },
        },
        graphs: {
          default: {
            start: 'checks',
            steps: {
              checks: { parallel: ['validate', 'review'], onPass: 'report' },
              validate: { prompt: 'validate' },
              review: { segment: 'review-loop', exits: { ok: 'checks' } },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const { runner, started, pass, fail } = pendingRunner()
    const run = await startRecorded(pipeline, { runner, records })
    await until(() => started('plan') === 1)
    pass('plan')
    await until(() => started('tickets') === 1)
    pass('tickets', oneTicket.tickets[0])
    await until(() => started('validate') === 1 && started('review--look') === 1)
    pass('validate', { result: 'blocked' })
    fail('review--look')
    await until(() => started('review--fix') === 1)
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await until(() => started('validate') === 2)
    pass('validate')
    pass('review--fix')
    await until(() => started('review--look') === 2)
    fail('review--look')
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.settled()
    run.machine.stop()

    const { runner: idle, calls } = fakeRunner()
    const again = resumed(idle, { records })
    await replayed(again)
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })

    expect(again.divergence()).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('rejoins the running lanes of two tickets stopped inside their parallel step', async () => {
    const { records, run } = await stoppedAt(['validate', 'review'], {
      planned: tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, []]),
      script: { '01:validate': ['hang'], '01:review': ['hang'], '02:validate': ['hang'], '02:review': ['hang'] },
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'checks.review.review.running' })
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'checks.review.review.running' })
    await settle()
    run.machine.stop()

    const { runner, calls, rejoined } = fakeRunner({}, { rejoin: { validate: ['hang'], review: ['hang'] } })
    resumed(runner, { records })
    await until(() => rejoined.length === 4)

    expect(rejoined.map((call) => `${call.ref.actorId.ticket}:${call.ref.step}`).sort()).toEqual([
      '01:review',
      '01:validate',
      '02:review',
      '02:validate',
    ])
    expect(calls.filter((call) => call.ref.step === 'validate' || call.ref.step === 'review')).toEqual([])
  })
})
