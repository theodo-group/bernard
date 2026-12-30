import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { fakeRecords, fakeRunner, pendingRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, GATED_STEPS } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { idle, untilInMemory } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { isAt } from '#orchestrator/status/status.ts'
import { createTicketMachine } from '#orchestrator/ticket/ticket.ts'
import { oneTicket, resumed, startRecorded, ticketAt } from './helpers.ts'

const retryFrom = (step: string) => ({ type: 'retry' as const, from: StepId.parse(step) })

function startTicket({
  maxFailures = 1,
  steps = GATED_STEPS,
  maxCrashes = 0,
}: {
  maxFailures?: number
  steps?: Record<string, unknown>
  maxCrashes?: number
} = {}) {
  const pipeline = aPipeline({
    maxCrashes,
    delivery: { graphs: { ticket: { maxFailures, steps } } },
  })
  const double = pendingRunner()
  const machine = createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery), runner: double.runner })
  const actor = createActor(machine, {
    input: {
      actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
      naming: DEFAULT_BRANCH_NAMING,
      graph: 'ticket',
      pipeline,
    },
  }).start()
  const at = (path: string) => untilInMemory(() => isAt(actor.getSnapshot(), `ticket.${path}`))
  const answered: Record<string, number> = {}
  const run = async (
    step: string,
    { how, ...outcome }: { how: 'pass' | 'fail' | 'crash' } & Record<string, unknown>,
  ) => {
    answered[step] = (answered[step] ?? 0) + 1
    await untilInMemory(() => double.started(step) >= (answered[step] ?? 0))
    return how === 'crash' ? double.crash(step) : double[how](step, outcome)
  }
  return { ...double, actor, at, run }
}

async function parkedInBlock() {
  const ticket = startTicket()
  const { run } = ticket
  await run('implement', { how: 'fail' })
  await run('implement', { how: 'pass' })
  await run('validate', { how: 'fail', failureClass: 'row-count', error: 'rows differ' })
  await run('implement', { how: 'fail' })
  await run('implement', { how: 'fail', error: 'still red' })
  await ticket.at('BLOCK')
  return ticket
}

describe('a parked ticket retried from a step', () => {
  describe('in BLOCK', () => {
    it('refills the failure budgets of the parked step and of the step it enters, so that one more failure of that step does not park the ticket', async () => {
      const ticket = await parkedInBlock()
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({ validate: 1, implement: 1 })

      const before = ticket.calls.length
      ticket.actor.send(retryFrom('validate'))
      await ticket.at('validate.running')

      expect(ticket.calls).toHaveLength(before + 1)
      const { context } = ticket.actor.getSnapshot()
      expect(context.failureCounts).toEqual({})
      expect(ticket.calls.at(-1)?.failures).toBeUndefined()

      await ticket.run('validate', { how: 'fail' })
      await ticket.at('implement.running')
    })

    it('hands the step the latest failed attempt of a step that routes to it', async () => {
      const ticket = await parkedInBlock()

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 5)

      expect(ticket.calls.at(-1)).toMatchObject({
        ref: { step: 'implement', attempt: 5 },
        failures: [{ step: { id: 'implement', attempt: 4 }, error: 'still red' }],
      })
      expect(ticket.calls.at(-1)?.failures?.[0]?.exhausted).toBeUndefined()
    })

    it('hands none when no step routes to it, not an earlier failure of another route', async () => {
      const ticket = await parkedInBlock()

      ticket.actor.send(retryFrom('code-review'))
      await untilInMemory(() => ticket.started('code-review') === 1)

      expect(ticket.calls.at(-1)?.failures).toBeUndefined()
      expect(ticket.actor.getSnapshot().context.failures).toBeUndefined()
    })

    it('clears the block and the resume point of a human block', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'pass' })
      await untilInMemory(() => ticket.started('validate') === 1)
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')
      expect(ticket.actor.getSnapshot().context.blocked).toEqual({ step: 'validate', reason: 'hold' })

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 2)

      const { context } = ticket.actor.getSnapshot()
      expect(context.blocked).toBeUndefined()
      expect(context.resume).toBeUndefined()
    })

    it('keeps the history of the step, so that its next attempt is #n+1', async () => {
      const ticket = await parkedInBlock()

      ticket.actor.send(retryFrom('validate'))
      await untilInMemory(() => ticket.started('validate') === 2)

      const attempts = ticket.actor.getSnapshot().context.history.filter(({ step }) => step === 'validate')
      expect(attempts.map(({ attempt }) => attempt)).toEqual([1])
      expect(ticket.calls.at(-1)).toMatchObject({ ref: { step: 'validate', attempt: 2 } })
    })

    it('drops the exhausted mark of a failure the pipeline routed on, the human having chosen to rerun', async () => {
      const ticket = startTicket({
        steps: {
          implement: { prompt: 'implement', onPass: 'validate' },
          validate: { prompt: 'validate', onPass: 'code-review', onFail: 'implement' },
          'code-review': {
            prompt: 'code-review',
            onPass: 'pull-request',
            onFail: 'apply-review',
            onExhausted: 'pull-request',
            maxFailures: 0,
          },
          'apply-review': { prompt: 'apply-review', onPass: 'code-review' },
          'pull-request': { prompt: 'pull-request', onPass: 'report' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'pass' })
      await ticket.run('code-review', { how: 'fail', failureClass: 'major', error: 'one blocker' })
      await ticket.run('pull-request', { how: 'fail' })
      await ticket.run('pull-request', { how: 'fail' })
      await ticket.at('BLOCK')

      ticket.actor.send(retryFrom('apply-review'))
      await untilInMemory(() => ticket.started('apply-review') === 1)

      expect(ticket.calls.at(-1)?.failures).toEqual([
        { step: { id: 'code-review', attempt: 1 }, class: 'major', error: 'one blocker' },
      ])
    })

    it('hands the step no error when the failed attempt it names is no longer the last of its step', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'fail', error: 'red' })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'pass' })
      await untilInMemory(() => ticket.started('code-review') === 1)
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 3)

      expect(ticket.calls.at(-1)?.failures).toEqual([{ step: { id: 'implement', attempt: 1 } }])
    })

    it('takes a plain retry as before', async () => {
      const ticket = await parkedInBlock()

      ticket.actor.send({ type: 'retry' })
      await untilInMemory(() => ticket.started('implement') === 5)

      expect(ticket.calls.at(-1)).toMatchObject({ ref: { step: 'implement', attempt: 5 } })
    })

    it('takes no gate and no unknown step', async () => {
      const ticket = await parkedInBlock()
      const { actor } = ticket

      expect(actor.getSnapshot().can(retryFrom('human-review'))).toBe(false)
      expect(actor.getSnapshot().can(retryFrom('nowhere'))).toBe(false)
      expect(actor.getSnapshot().can(retryFrom('pull-request'))).toBe(true)
    })
  })

  describe('in a step parked failed or blocked', () => {
    it('leaves a step parked failed for the step, and refills the budget of the parked step', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'fail' })
      await ticket.run('implement', { how: 'crash' })
      await ticket.at('implement.failed')
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({ implement: 1 })

      const before = ticket.calls.length
      ticket.actor.send(retryFrom('validate'))
      await untilInMemory(() => ticket.started('validate') === 1)

      expect(ticket.calls).toHaveLength(before + 1)
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({})
      expect(ticket.calls.at(-1)?.failures).toBeUndefined()
      expect(ticket.started('implement')).toBe(2)
    })

    it('leaves a step parked blocked for the step, with the failure of the step that routes to it', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', error: 'rows differ' })
      await ticket.run('implement', { how: 'pass', result: 'blocked' })
      await ticket.at('implement.blocked')

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 3)

      expect(ticket.calls.at(-1)?.failures).toEqual([{ step: { id: 'validate', attempt: 1 }, error: 'rows differ' }])
      expect(ticket.actor.getSnapshot().context.history.filter(({ step }) => step === 'implement')).toHaveLength(2)
    })

    it('resets the crashes of the parked step', async () => {
      const ticket = startTicket({ maxCrashes: 1 })
      await ticket.run('implement', { how: 'crash' })
      await untilInMemory(() => ticket.started('implement') === 2)
      await ticket.run('implement', { how: 'crash' })
      await ticket.at('implement.failed')
      expect(ticket.actor.getSnapshot().context.steps[StepId.parse('implement')]?.crashes).toBe(1)

      ticket.actor.send(retryFrom('validate'))
      await untilInMemory(() => ticket.started('validate') === 1)

      expect(ticket.actor.getSnapshot().context.steps[StepId.parse('implement')]?.crashes).toBe(0)
    })

    it('takes a plain retry of a step parked failed as before', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'fail' })
      await ticket.run('implement', { how: 'crash' })
      await ticket.at('implement.failed')

      ticket.actor.send({ type: 'retry' })
      await untilInMemory(() => ticket.started('implement') === 3)
    })

    it('takes no retry from a step outside the graph in a step parked failed', async () => {
      const ticket = startTicket()
      await ticket.run('implement', { how: 'fail' })
      await ticket.run('implement', { how: 'crash' })
      await ticket.at('implement.failed')

      expect(ticket.actor.getSnapshot().can(retryFrom('nowhere'))).toBe(false)
    })

    it('does not hand the failure of a step that ran out of failures to the step its onExhausted routes to', async () => {
      const ticket = startTicket({
        steps: {
          implement: { prompt: 'implement', onPass: 'validate' },
          validate: {
            prompt: 'validate',
            onPass: 'report',
            onFail: 'implement',
            onExhausted: 'pull-request',
            maxFailures: 0,
          },
          'pull-request': { prompt: 'pull-request', onPass: 'report' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', error: 'rows differ' })
      await ticket.run('pull-request', { how: 'crash' })
      await ticket.at('pull-request.failed')

      ticket.actor.send(retryFrom('pull-request'))
      await untilInMemory(() => ticket.started('pull-request') === 2)

      expect(ticket.calls.at(-1)?.failures).toBeUndefined()
    })
  })

  describe('with a failure class routed to another step', () => {
    const steps = {
      implement: { prompt: 'implement', onPass: 'validate' },
      validate: { prompt: 'validate', onPass: 'report', onFail: { 'row-count': 'fix-data' } },
      'fix-data': { prompt: 'fix-data', onPass: 'validate' },
      report: { prompt: 'report', onPass: 'DONE' },
    }

    async function blockedAfterRowCount() {
      const ticket = startTicket({ steps })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', failureClass: 'row-count', error: 'rows differ' })
      await untilInMemory(() => ticket.started('fix-data') === 1)
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')
      return ticket
    }

    it('hands the step the failure of its class that was routed to it', async () => {
      const ticket = await blockedAfterRowCount()

      ticket.actor.send(retryFrom('fix-data'))
      await untilInMemory(() => ticket.started('fix-data') === 2)

      expect(ticket.calls.at(-1)?.failures).toEqual([
        { step: { id: 'validate', attempt: 1 }, class: 'row-count', error: 'rows differ' },
      ])
    })

    it('hands the step no failure of a class that was routed to another step', async () => {
      const ticket = await blockedAfterRowCount()

      ticket.actor.send(retryFrom('validate'))
      await untilInMemory(() => ticket.started('validate') === 2)

      expect(ticket.calls.at(-1)?.failures).toBeUndefined()
    })
  })

  describe('with a failed attempt that is no longer the last of its step', () => {
    it('hands the step the error of the attempt it was routed from, not of the later failure', async () => {
      const ticket = startTicket({
        steps: {
          implement: { prompt: 'implement', onPass: 'validate' },
          validate: { prompt: 'validate', onPass: 'report', onFail: { 'row-count': 'fix-data' } },
          'fix-data': { prompt: 'fix-data', onPass: 'validate' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', failureClass: 'row-count', error: 'rows differ' })
      await ticket.run('fix-data', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', error: 'tests red' })
      await ticket.at('BLOCK')

      ticket.actor.send(retryFrom('fix-data'))
      await untilInMemory(() => ticket.started('fix-data') === 2)

      expect(ticket.calls.at(-1)?.failures).toEqual([{ step: { id: 'validate', attempt: 1 }, class: 'row-count' }])
    })
  })

  describe('with a failure class that no route names', () => {
    it('hands the step the failure that falls back to its default route', async () => {
      const ticket = startTicket({ maxFailures: 3 })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'fail', failureClass: 'row-count', error: 'rows differ' })
      await ticket.run('implement', { how: 'pass' })
      await ticket.run('validate', { how: 'pass' })
      await untilInMemory(() => ticket.started('code-review') === 1)
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 3)

      expect(ticket.calls.at(-1)?.failures).toEqual([{ step: { id: 'validate', attempt: 1 }, class: 'row-count' }])
    })
  })

  describe('with a parallel step', () => {
    const steps = {
      implement: { prompt: 'implement', onPass: 'checks' },
      checks: { parallel: ['validate', 'review'], onPass: 'report' },
      report: { prompt: 'report', onPass: 'DONE' },
      validate: { prompt: 'validate' },
      review: { prompt: 'review' },
    }

    it('enters a parallel step as a new entry, running every lane again, and takes no step of a lane', async () => {
      const ticket = startTicket({ steps })
      await ticket.run('implement', { how: 'pass' })
      await untilInMemory(() => ticket.started('validate') === 1 && ticket.started('review') === 1)
      await ticket.run('validate', { how: 'pass' })
      await idle()
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')

      expect(ticket.actor.getSnapshot().can(retryFrom('validate'))).toBe(false)
      ticket.actor.send(retryFrom('checks'))

      await untilInMemory(() => ticket.started('validate') === 2 && ticket.started('review') === 2)
    })

    it('hands the step a parallel step routes to the failed attempt of a lane', async () => {
      const ticket = startTicket({
        steps: {
          ...steps,
          checks: { parallel: ['validate', 'review'], onPass: 'report', onFail: { validate: 'implement' } },
        },
      })
      await ticket.run('implement', { how: 'pass' })
      await untilInMemory(() => ticket.started('validate') === 1 && ticket.started('review') === 1)
      await ticket.run('validate', { how: 'fail', error: 'rows differ' })
      await ticket.run('review', { how: 'pass' })
      await untilInMemory(() => ticket.started('implement') === 2)
      ticket.actor.send({ type: 'block', reason: 'hold' })
      await ticket.at('BLOCK')

      ticket.actor.send(retryFrom('implement'))
      await untilInMemory(() => ticket.started('implement') === 3)

      expect(ticket.calls.at(-1)?.failures).toEqual([{ step: { id: 'validate', attempt: 1 }, error: 'rows differ' }])
    })

    describe('a lane step parked blocked', () => {
      async function laneBlocked() {
        const ticket = startTicket({ steps })
        await ticket.run('implement', { how: 'pass' })
        await untilInMemory(() => ticket.started('validate') === 1 && ticket.started('review') === 1)
        await ticket.run('validate', { how: 'pass', result: 'blocked' })
        await ticket.run('review', { how: 'pass' })
        await idle()
        expect(ticket.actor.getSnapshot().value).toEqual({
          ticket: { checks: { validate: { validate: 'blocked' }, review: 'PASSED' } },
        })
        return ticket
      }

      it('is retried from a top-level step', async () => {
        const ticket = await laneBlocked()

        ticket.actor.send(retryFrom('implement'))

        await untilInMemory(() => ticket.started('implement') === 2)
      })

      it('is retried from its parallel step, running every lane again', async () => {
        const ticket = await laneBlocked()

        ticket.actor.send(retryFrom('checks'))

        await untilInMemory(() => ticket.started('validate') === 2 && ticket.started('review') === 2)
      })
    })
  })
})

describe('a retry from a step in a record', () => {
  it('replays to the state of the live run, and a resume goes on from it', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: { graphs: { ticket: { maxFailures: 0 } } },
    })
    const records = fakeRecords()
    const failed = { result: 'failed' as const, failureClass: 'row-count', error: 'rows differ' }
    const first = fakeRunner({ ...oneTicket, validate: [failed], 'code-review': ['hang'] })
    const run = await startRecorded(pipeline, { runner: first.runner, records })
    await ticketAt(run, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: retryFrom('code-review') })
    await untilInMemory(() => first.calls.some((call) => call.ref.step === 'code-review'))
    await run.settled()
    run.stop()

    expect(records.lines('01').find((line) => line.kind === 'event' && line.event.type === 'retry')).toMatchObject({
      event: { type: 'retry', from: 'code-review' },
    })

    const again = fakeRunner({ 'code-review': ['hang'] })
    const resumedRun = resumed(again.runner, { records })
    await ticketAt(resumedRun, { ticket: id.FIRST_TICKET, path: 'code-review.running' })
    await untilInMemory(() => again.calls.length > 0)
    expect(again.calls[0]).toMatchObject({ ref: { step: 'code-review', attempt: 2 } })
    expect(again.calls.map((call) => call.ref.step)).not.toContain('validate')
    resumedRun.stop()
  })
})
