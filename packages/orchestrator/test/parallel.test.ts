import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import type { WorkingCopy } from '@bernard/orchestrator/ports'
import { fakeWorkingCopy, pendingRunner } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aDecision } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { actorView, insideGraph, isAt } from '#orchestrator/status/status.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import { createTicketMachine } from '#orchestrator/ticket/ticket.ts'
import { settle, until } from './helpers.ts'

function parallelPipeline({
  lanes = ['validate', 'review'],
  checks = {},
  steps = {},
  maxCrashes = 0,
  scopes = {},
}: {
  lanes?: string[]
  checks?: Record<string, unknown>
  steps?: Record<string, unknown>
  maxCrashes?: number
  scopes?: Record<string, { write: string[] }>
} = {}) {
  return aPipeline({
    maxCrashes,
    scopes,
    delivery: {
      graphs: {
        ticket: {
          start: 'implement',
          steps: {
            implement: { prompt: 'implement', onPass: 'checks' },
            checks: { parallel: lanes, onPass: 'report', ...checks },
            report: { prompt: 'report', onPass: 'DONE' },
            ...Object.fromEntries(lanes.map((lane) => [lane, { prompt: lane }])),
            ...steps,
          },
        },
      },
    },
  })
}

function startTicket(pipeline: ReturnType<typeof parallelPipeline>, workingCopy?: WorkingCopy) {
  const double = pendingRunner()
  const runner = workingCopy === undefined ? double.runner : { ...double.runner, workingCopy }
  const machine = createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery), runner })
  const actor = createActor(machine, {
    input: { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, ticket: id.FIRST_TICKET, graph: 'ticket', pipeline },
  }).start()
  return { ...double, actor, done: () => waitFor(actor, (s) => s.status === 'done', { timeout: 2000 }) }
}

function hangingScopeCheck(onlyStep?: string) {
  let checks = 0
  const workingCopy: WorkingCopy = {
    ...fakeWorkingCopy({}).workingCopy,
    changedSince: (request: StepRequest) => {
      if (onlyStep !== undefined && request.step !== onlyStep) {
        return Promise.resolve([])
      }
      checks += 1
      return new Promise<string[]>(() => {})
    },
  }
  return { workingCopy, checks: () => checks }
}

async function reachChecks(ticket: ReturnType<typeof startTicket>, lanes = ['validate', 'review']) {
  await until(() => ticket.started('implement') === 1)
  ticket.pass('implement')
  await until(() => lanes.every((lane) => ticket.started(lane) >= 1))
}

describe('a parallel step in the ticket machine', () => {
  it('starts every lane before one of them ends, then takes onPass', async () => {
    const ticket = startTicket(parallelPipeline())
    await reachChecks(ticket)
    expect(ticket.started('validate')).toBe(1)
    expect(ticket.started('review')).toBe(1)

    ticket.pass('validate')
    await settle()
    expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
    ticket.pass('review')

    const done = await ticket.done()
    expect(done.output).toEqual({ ticket: id.FIRST_TICKET, merged: false })
  })

  it('lets the other lane end when one fails, and runs the parallel step again when its onFail map has no key for the failed lane', async () => {
    const ticket = startTicket(parallelPipeline({ checks: { onFail: { review: 'implement' } } }))
    await reachChecks(ticket)

    ticket.fail('validate', { error: 'red' })
    await settle()
    expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
    expect(ticket.started('implement')).toBe(1)
    ticket.pass('review')

    await until(() => ticket.started('validate') === 2 && ticket.started('review') === 2)
    expect(ticket.started('implement')).toBe(1)
  })

  it('routes the first failed lane in the order of the parallel step, with the failures of both lanes', async () => {
    const ticket = startTicket(
      parallelPipeline({
        checks: { onFail: { validate: 'implement', review: 'fix' } },
        steps: { fix: { prompt: 'fix', onPass: 'checks' } },
      }),
    )
    await reachChecks(ticket)

    ticket.fail('review', { error: 'bad naming' })
    ticket.fail('validate', { error: 'red' })

    await until(() => ticket.started('implement') === 2)
    const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
    expect(routed?.failures?.map((failure) => [failure.step.id, failure.error])).toEqual([
      ['validate', 'red'],
      ['review', 'bad naming'],
    ])
    expect(ticket.started('fix')).toBe(0)
  })

  it('runs every lane again when a route reaches the parallel step again', async () => {
    const ticket = startTicket(parallelPipeline({ checks: { onFail: 'implement' } }))
    await reachChecks(ticket)
    ticket.pass('review')
    ticket.fail('validate')

    await until(() => ticket.started('implement') === 2)
    ticket.pass('implement')

    await until(() => ticket.started('validate') === 2 && ticket.started('review') === 2)
  })

  describe('crashes', () => {
    it('runs again the crashed lane only', async () => {
      const ticket = startTicket(parallelPipeline({ maxCrashes: 1 }))
      await reachChecks(ticket)
      ticket.pass('validate')
      ticket.crash('review')
      await until(() => ticket.started('review') === 2)
      expect(ticket.started('validate')).toBe(1)
      ticket.pass('review')

      await ticket.done()
    })

    it('fails the lane when the crashes are used up, once the other lane ended', async () => {
      const ticket = startTicket(parallelPipeline({ checks: { onFail: { review: 'implement' } } }))
      await reachChecks(ticket)

      ticket.crash('review')
      await settle()
      expect(ticket.started('implement')).toBe(1)
      ticket.pass('validate')

      await until(() => ticket.started('implement') === 2)
      const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
      expect(routed?.failures?.map((failure) => failure.step.id)).toEqual(['review'])
    })
  })

  describe('a gate lane', () => {
    const gated = (checks: Record<string, unknown> = {}) =>
      parallelPipeline({
        lanes: ['validate', 'approval'],
        checks: { onFail: { approval: 'implement' }, ...checks },
        steps: { approval: { gate: true, onPass: 'checks' } },
      })

    it('passes once it is approved', async () => {
      const ticket = startTicket(gated())
      await reachChecks(ticket, ['validate'])
      ticket.pass('validate')
      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.checks.approval.approval'), { timeout: 2000 })

      ticket.actor.send({ type: 'gate.approved' })

      expect((await ticket.done()).status).toBe('done')
    })

    it('passes a decide-and-log gate lane without a human', async () => {
      const ticket = startTicket(
        parallelPipeline({
          lanes: ['validate', 'approval'],
          steps: { approval: { gate: true, policy: 'decide-and-log', onPass: 'checks' } },
        }),
      )
      await reachChecks(ticket, ['validate'])
      ticket.pass('validate')

      expect((await ticket.done()).status).toBe('done')
    })

    it('fails with the feedback it was given when changes are requested', async () => {
      const ticket = startTicket(gated())
      await reachChecks(ticket, ['validate'])
      ticket.pass('validate')
      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.checks.approval.approval'), { timeout: 2000 })

      ticket.actor.send({ type: 'gate.changesRequested', feedback: 'rename the table' })

      await until(() => ticket.started('implement') === 2)
      const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
      expect(routed?.feedback).toBe('rename the table')
      expect(routed?.failures?.map((failure) => failure.error)).toEqual(['rename the table'])
    })
  })

  it('runs the ending lane before DONE', async () => {
    const ticket = startTicket(
      parallelPipeline({
        lanes: ['validate', 'pull-request'],
      }),
    )
    await until(() => ticket.started('implement') === 1)
    ticket.pass('implement')
    await until(() => ticket.started('pull-request') === 1)
    ticket.pass('validate')
    await settle()
    expect(ticket.actor.getSnapshot().status).toBe('active')

    ticket.pass('pull-request')

    expect((await ticket.done()).status).toBe('done')
  })

  it('runs again only the lanes that did not end after a block and a retry', async () => {
    const ticket = startTicket(parallelPipeline())
    await reachChecks(ticket)
    ticket.pass('validate')
    await settle()

    ticket.actor.send({ type: 'block', reason: 'wait for the API' })
    await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
    expect(ticket.actor.getSnapshot().context.blocked?.step).toBe('review')
    ticket.actor.send({ type: 'retry' })

    await until(() => ticket.started('review') === 2)
    expect(ticket.started('validate')).toBe(1)
    const attempts = ticket.calls.filter((call) => call.step === 'review').map((call) => call.attempt)
    expect(attempts).toEqual([1, 2])
    ticket.pass('review')
    expect((await ticket.done()).status).toBe('done')
  })

  it('keeps a lane that failed before a block failed after the retry, and routes its failure at the join', async () => {
    const ticket = startTicket(parallelPipeline({ checks: { onFail: { validate: 'implement' } } }))
    await reachChecks(ticket)
    ticket.fail('validate', { error: 'red' })
    await settle()

    ticket.actor.send({ type: 'block', reason: 'wait for the API' })
    await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
    ticket.actor.send({ type: 'retry' })
    await until(() => ticket.started('review') === 2)
    expect(ticket.started('validate')).toBe(1)
    ticket.pass('review')

    await until(() => ticket.started('implement') === 2)
    const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
    expect(routed?.failures?.map((failure) => [failure.step.id, failure.error])).toEqual([['validate', 'red']])
  })

  describe('a lane that waits on a human', () => {
    it('lets the other lane end while a lane waits for answers, then runs the lane again once answered', async () => {
      const ticket = startTicket(parallelPipeline())
      await reachChecks(ticket)
      const decision = aDecision()

      ticket.pass('review', { decisions: [decision] })
      ticket.pass('validate')
      await settle()
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
      expect(ticket.started('review')).toBe(1)

      ticket.actor.send({ type: 'decisions.answered', answers: new Map([[decision.id, 'USD']]) })
      await until(() => ticket.started('review') === 2)
      expect(ticket.started('validate')).toBe(1)
      ticket.pass('review')

      expect((await ticket.done()).status).toBe('done')
    })

    it('lets the lane end without running it again once a human keeps every choice of its decisions', async () => {
      const ticket = startTicket(parallelPipeline())
      await reachChecks(ticket)

      ticket.pass('review', { decisions: [aDecision()] })
      ticket.pass('validate')
      await settle()
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)

      ticket.actor.send({ type: 'decisions.confirmed' })

      expect((await ticket.done()).status).toBe('done')
      expect(ticket.started('review')).toBe(1)
    })

    it('lets the other lane end while a lane is blocked, then runs the lane again on a retry', async () => {
      const ticket = startTicket(parallelPipeline())
      await reachChecks(ticket)

      ticket.pass('review', { result: 'blocked', error: 'no access' })
      ticket.pass('validate')
      await settle()
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)

      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('review') === 2)
      expect(ticket.started('validate')).toBe(1)
      ticket.pass('review')

      expect((await ticket.done()).status).toBe('done')
    })
  })

  describe('the failure budget', () => {
    it('counts the failures under the name of the parallel step and routes to onExhausted when none is left', async () => {
      const ticket = startTicket(
        parallelPipeline({
          checks: { maxFailures: 1, onExhausted: 'wrap-up' },
          steps: { 'wrap-up': { prompt: 'wrap-up', onPass: 'report' } },
        }),
      )
      await reachChecks(ticket)
      ticket.fail('validate')
      ticket.pass('review')
      await until(() => ticket.started('validate') === 2)
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({ checks: 1 })

      ticket.fail('validate')
      ticket.pass('review')

      await until(() => ticket.started('wrap-up') === 1)
      expect(ticket.actor.getSnapshot().context.exhausted).toEqual(['checks'])
    })
    it('parks the ticket in BLOCK when no failure is left and onExhausted is left to its default, and a retry runs the lanes again', async () => {
      const ticket = startTicket(parallelPipeline({ checks: { maxFailures: 1 } }))
      await reachChecks(ticket)
      ticket.fail('validate')
      ticket.pass('review')
      await until(() => ticket.started('validate') === 2)

      ticket.fail('validate')
      ticket.pass('review')

      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      expect(ticket.actor.getSnapshot().context.exhausted).toEqual(['checks'])
      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('validate') === 3 && ticket.started('review') === 3)
    })
    it('refills the budget of the parallel step on a retry when its failures go to another step', async () => {
      const ticket = startTicket(
        parallelPipeline({
          checks: { maxFailures: 1, onFail: 'fix' },
          steps: { fix: { prompt: 'fix', onPass: 'checks' } },
        }),
      )
      const failChecks = async (round: number) => {
        await until(() => ticket.started('validate') === round && ticket.started('review') === round)
        ticket.fail('validate')
        ticket.pass('review')
      }
      await reachChecks(ticket)
      await failChecks(1)
      await until(() => ticket.started('fix') === 1)
      ticket.pass('fix')
      await failChecks(2)
      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })

      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('fix') === 2)
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({})
      ticket.pass('fix')
      await failChecks(3)

      await until(() => ticket.started('fix') === 3)
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.fix')).toBe(true)
    })
    it('refills the budget of the parallel step on a retry, so a lane that fails again is run again instead of blocking', async () => {
      const ticket = startTicket(parallelPipeline({ checks: { maxFailures: 1 } }))
      await reachChecks(ticket)
      ticket.fail('validate')
      ticket.pass('review')
      await until(() => ticket.started('validate') === 2)
      ticket.fail('validate')
      ticket.pass('review')
      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('validate') === 3 && ticket.started('review') === 3)
      expect(ticket.actor.getSnapshot().context.failureCounts).toEqual({})

      ticket.fail('validate')
      ticket.pass('review')

      await until(() => ticket.started('validate') === 4)
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
    })
  })

  it.each([
    { name: 'blocked', outcome: { result: 'blocked' as const, error: 'no access' }, on: 'retry' },
    { name: 'asking a question', outcome: { decisions: [aDecision()] }, on: 'answers' },
  ])('waits on a human for a later lane that is $name, while the first one runs', async ({ outcome, on }) => {
    const ticket = startTicket(aPipeline({ decisions: 'block', delivery: parallelPipeline().delivery }))
    await reachChecks(ticket)

    ticket.pass('review', outcome)
    await settle()

    const snapshot = ticket.actor.getSnapshot()
    expect(actorView(snapshot, insideGraph(snapshot.value))).toMatchObject({ state: 'waiting', step: 'review', on })
  })

  it('parks a ticket mid-parallel step with the reason and the flag of a feature block', async () => {
    const ticket = startTicket(parallelPipeline())
    await reachChecks(ticket)

    ticket.actor.send({ type: 'block', reason: 'freeze', byFeature: true })
    await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })

    expect(ticket.actor.getSnapshot().context.blocked).toEqual({ step: 'validate', reason: 'freeze', byFeature: true })
  })

  it('checks the scope again after a retry when a lane was blocked during its scope check', async () => {
    const pipeline = aPipeline({ scopes: { validate: { write: ['src/**'] } }, delivery: parallelPipeline().delivery })
    const scope = hangingScopeCheck()
    const ticket = startTicket(pipeline, scope.workingCopy)
    await until(() => ticket.started('implement') === 1)
    ticket.pass('implement')
    await until(() => ticket.started('validate') === 1)
    ticket.pass('validate', {})
    await until(() => scope.checks() === 1)

    ticket.actor.send({ type: 'block', reason: 'wait for the API' })
    await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
    expect(ticket.actor.getSnapshot().context.steps[StepId.parse('validate')]?.session?.afterFailedCheck).toBe(true)
    ticket.actor.send({ type: 'retry' })

    await until(() => scope.checks() === 2)
    expect(ticket.started('validate')).toBe(1)
  })

  it('takes no retry from another step while a sibling lane holds a session whose scope check has not run', async () => {
    const pipeline = aPipeline({ scopes: { review: { write: ['notes/**'] } }, delivery: parallelPipeline().delivery })
    const scope = hangingScopeCheck()
    const ticket = startTicket(pipeline, scope.workingCopy)
    await until(() => ticket.started('implement') === 1)
    ticket.pass('implement')
    await until(() => ticket.started('validate') === 1 && ticket.started('review') === 1)
    ticket.pass('review', {})
    await until(() => scope.checks() === 1)

    ticket.actor.send({ type: 'block', reason: 'wait for the API' })
    const parked = await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
    expect(parked.context.blocked?.step).toBe('validate')
    expect(parked.can({ type: 'retry', from: StepId.parse('implement') })).toBe(false)
    expect(actorView(parked, insideGraph(parked.value))).not.toHaveProperty('retrySteps')
    ticket.actor.send({ type: 'retry' })

    await until(() => scope.checks() === 2)
    expect(ticket.started('implement')).toBe(1)
  })

  describe('a lane that calls a segment', () => {
    const calling = (
      checks: Record<string, unknown> = {},
      {
        maxFailures,
        codeReview = { onPass: 'apply-review', onFail: 'reviewed' },
        maxCrashes = 0,
        scopes = {},
      }: {
        maxFailures?: number
        codeReview?: Record<string, unknown>
        maxCrashes?: number
        scopes?: Record<string, { write: string[] }>
      } = {},
    ) =>
      aPipeline({
        maxCrashes,
        scopes,
        delivery: {
          segments: {
            review: {
              start: 'code-review',
              exits: ['reviewed'],
              steps: {
                'code-review': { prompt: 'code-review', ...codeReview },
                'apply-review': { prompt: 'apply-review', onPass: 'reviewed' },
              },
            },
          },
          graphs: {
            ticket: {
              start: 'implement',
              ...(maxFailures !== undefined && { maxFailures }),
              steps: {
                implement: { prompt: 'implement', onPass: 'checks' },
                checks: { parallel: ['validate', 'review'], onPass: 'report', ...checks },
                report: { prompt: 'report', onPass: 'DONE' },
                validate: { prompt: 'validate' },
                review: { segment: 'review', exits: { reviewed: 'checks' } },
              },
            },
          },
        },
      })

    it('gives the checkpoint of the parallel step to the step the lane starts on only', async () => {
      const copy = fakeWorkingCopy({})
      const ticket = startTicket(
        calling(
          {},
          {
            scopes: {
              validate: { write: ['reports/**'] },
              'review--code-review': { write: ['notes/**'] },
              'review--apply-review': { write: ['src/**'] },
            },
          },
        ),
        copy.workingCopy,
      )
      await reachChecks(ticket, ['validate', 'review--code-review'])
      ticket.pass('review--code-review')
      await until(() => ticket.started('review--apply-review') === 1)

      expect(ticket.calls.find((call) => call.step === 'review--code-review')).toMatchObject({ checkpoint: 'start' })
      expect(ticket.calls.find((call) => call.step === 'review--apply-review')).not.toHaveProperty('checkpoint')
      expect(copy.checkpoints).toEqual([
        'checks',
        'validate (given)',
        'review--code-review (given)',
        'review--apply-review',
      ])
    })

    it('gives the checkpoint to the step the lane starts on, though the segment declares another step first', async () => {
      const copy = fakeWorkingCopy({})
      const pipeline = calling(
        {},
        { scopes: { 'review--code-review': { write: ['notes/**'] }, 'review--apply-review': { write: ['src/**'] } } },
      )
      const segment = pipeline.delivery.segments?.review
      if (segment === undefined) {
        throw new Error('the pipeline declares no review segment')
      }
      segment.steps = Object.fromEntries(Object.entries(segment.steps).reverse())
      const ticket = startTicket(pipeline, copy.workingCopy)
      await reachChecks(ticket, ['validate', 'review--code-review'])

      expect(ticket.calls.find((call) => call.step === 'review--code-review')).toMatchObject({ checkpoint: 'start' })
      expect(copy.checkpoints).not.toContain('review--code-review')
    })

    it('takes its own checkpoint when the first step of the lane runs again in the same entry', async () => {
      const copy = fakeWorkingCopy({})
      const ticket = startTicket(
        calling(
          {},
          {
            codeReview: { prompt: 'codeReview', onPass: 'apply-review', onFail: 'code-review' },
            scopes: { 'review--code-review': { write: ['notes/**'] } },
          },
        ),
        copy.workingCopy,
      )
      await reachChecks(ticket, ['validate', 'review--code-review'])

      ticket.fail('review--code-review', { error: 'again' })
      await until(() => ticket.started('review--code-review') === 2)

      expect(ticket.calls.filter((call) => call.step === 'review--code-review')[1]).not.toHaveProperty('checkpoint')
      expect(copy.checkpoints).toContain('review--code-review')
    })

    it('runs the steps of the segment in sequence inside the lane, next to the other lane', async () => {
      const ticket = startTicket(calling())
      await reachChecks(ticket, ['validate', 'review--code-review'])
      expect(ticket.started('review--apply-review')).toBe(0)

      ticket.pass('review--code-review')
      await until(() => ticket.started('review--apply-review') === 1)
      ticket.pass('validate')
      ticket.pass('review--apply-review')

      expect((await ticket.done()).status).toBe('done')
    })

    it('fails the lane when a step of the segment fails towards an exit', async () => {
      const ticket = startTicket(calling({ onFail: { review: 'implement' } }))
      await reachChecks(ticket, ['validate', 'review--code-review'])
      ticket.pass('validate')
      ticket.fail('review--code-review', { error: 'blocking finding' })

      await until(() => ticket.started('implement') === 2)
      const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
      expect(routed?.failures?.map((failure) => failure.step.id)).toEqual(['review--code-review'])
    })

    it('parks the ticket in BLOCK when a step of the segment has no failure left, and a retry runs the parallel step again', async () => {
      const ticket = startTicket(calling({}, { maxFailures: 1 }))
      await reachChecks(ticket, ['validate', 'review--code-review'])
      ticket.pass('validate')
      ticket.fail('review--code-review')
      await until(() => ticket.started('review--code-review') === 2)
      ticket.pass('validate')
      ticket.fail('review--code-review')

      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      expect(ticket.actor.getSnapshot().context.exhausted).toEqual(['review--code-review'])
      expect(ticket.actor.getSnapshot().context.resume).toBe('checks')
      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('review--code-review') === 3)
    })
    describe('when a step of the segment fails to another step of the segment', () => {
      const inside = { codeReview: { prompt: 'codeReview', onPass: 'reviewed', onFail: 'apply-review' } }

      it('keeps the failure inside the lane, and hands it to the next step of the segment only', async () => {
        const ticket = startTicket(calling({}, { ...inside, maxCrashes: 1 }))
        await reachChecks(ticket, ['validate', 'review--code-review'])
        ticket.fail('review--code-review', { error: 'rename it' })

        await until(() => ticket.started('review--apply-review') === 1)
        expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
        const fixing = ticket.calls.find((call) => call.step === 'review--apply-review')
        expect(fixing?.failures?.map((failure) => [failure.step.id, failure.error])).toEqual([
          ['review--code-review', 'rename it'],
        ])
        ticket.crash('validate')
        await until(() => ticket.started('validate') === 2)
        expect(ticket.calls.filter((call) => call.step === 'validate').map((call) => call.failures)).toEqual([
          undefined,
          undefined,
        ])

        ticket.pass('review--apply-review')
        ticket.pass('validate')
        expect((await ticket.done()).status).toBe('done')
      })

      it('does not send the join a failure the lane fixed', async () => {
        const ticket = startTicket(calling({ onFail: { validate: 'implement' } }, inside))
        await reachChecks(ticket, ['validate', 'review--code-review'])
        ticket.fail('review--code-review', { error: 'rename it' })
        await until(() => ticket.started('review--apply-review') === 1)
        ticket.pass('review--apply-review')
        ticket.fail('validate', { error: 'red' })

        await until(() => ticket.started('implement') === 2)
        const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
        expect(routed?.failures?.map((failure) => [failure.step.id, failure.error])).toEqual([['validate', 'red']])
      })
    })

    it('counts the session of a lane aborted when a sibling step runs out of failures, so the next run is its #2', async () => {
      const ticket = startTicket(
        calling(
          {},
          { maxFailures: 1, codeReview: { prompt: 'codeReview', onPass: 'apply-review', onFail: 'code-review' } },
        ),
      )
      await reachChecks(ticket, ['validate', 'review--code-review'])
      ticket.fail('review--code-review')
      await until(() => ticket.started('review--code-review') === 2)
      ticket.fail('review--code-review')

      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('validate') === 2)
      expect(ticket.calls.filter((call) => call.step === 'validate').map((call) => call.attempt)).toEqual([1, 2])
    })

    it('refills the budget of a step of the segment on a retry, so it runs again on its next failure instead of blocking', async () => {
      const ticket = startTicket(
        calling(
          {},
          { maxFailures: 1, codeReview: { prompt: 'codeReview', onPass: 'apply-review', onFail: 'code-review' } },
        ),
      )
      await reachChecks(ticket, ['validate', 'review--code-review'])
      ticket.fail('review--code-review')
      await until(() => ticket.started('review--code-review') === 2)
      ticket.fail('review--code-review')
      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      ticket.actor.send({ type: 'retry' })
      await until(() => ticket.started('review--code-review') === 3)

      ticket.fail('review--code-review')

      await until(() => ticket.started('review--code-review') === 4)
      expect(isAt(ticket.actor.getSnapshot(), 'ticket.checks')).toBe(true)
    })

    it('checks the scope of a lane again on a retry when a sibling step ran out of failures during its scope check', async () => {
      const scope = hangingScopeCheck('validate')
      const pipeline = calling(
        {},
        {
          maxFailures: 1,
          codeReview: { prompt: 'codeReview', onPass: 'apply-review', onFail: 'code-review' },
          scopes: { validate: { write: ['src/**'] } },
        },
      )
      const ticket = startTicket(pipeline, scope.workingCopy)
      await until(() => ticket.started('implement') === 1)
      ticket.pass('implement')
      await until(() => ticket.started('validate') === 1 && ticket.started('review--code-review') === 1)
      ticket.pass('validate', {})
      await until(() => scope.checks() === 1)
      ticket.fail('review--code-review')
      await until(() => ticket.started('review--code-review') === 2)
      ticket.fail('review--code-review')

      await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })
      expect(ticket.actor.getSnapshot().context.blocked).toBeUndefined()
      ticket.actor.send({ type: 'retry' })

      await until(() => scope.checks() === 2)
      expect(ticket.started('validate')).toBe(1)
    })
  })
})

describe('the working copy of a parallel step', () => {
  const scoped = { validate: { write: ['reports/**'] }, review: { write: ['notes/**'] } }

  async function runChecks({
    scopes,
    changes,
    checks,
  }: {
    scopes: Record<string, { write: string[] }>
    changes: Record<string, string[][]>
    checks?: Record<string, unknown>
  }) {
    const copy = fakeWorkingCopy(changes)
    const ticket = startTicket(parallelPipeline({ scopes, ...(checks !== undefined && { checks }) }), copy.workingCopy)
    await reachChecks(ticket)
    const { restored, saved, checkpoints } = copy
    return { ...ticket, restored, saved, checkpoints }
  }

  it('asks the working copy for one checkpoint at the entry of the parallel step, and every lane carries it with the scopes of its sibling', async () => {
    const ticket = await runChecks({ scopes: scoped, changes: {} })

    expect(ticket.checkpoints).toEqual(['checks', 'validate (given)', 'review (given)'])
    const requestOf = (step: string) => ticket.calls.find((call) => call.step === step)
    expect(requestOf('validate')).toMatchObject({
      checkpoint: 'start',
      writeScope: ['reports/**'],
      siblingScopes: ['notes/**'],
    })
    expect(requestOf('review')).toMatchObject({
      checkpoint: 'start',
      writeScope: ['notes/**'],
      siblingScopes: ['reports/**'],
    })
  })

  it("does not see a lane's write into the scope of its sibling", async () => {
    const ticket = await runChecks({ scopes: scoped, changes: { validate: [['reports/a.md', 'notes/b.md']] } })

    ticket.pass('validate')
    ticket.pass('review')
    await ticket.done()
    expect(ticket.restored).toEqual([])
  })

  it("refuses and restores a read-only lane's write outside the scopes of its siblings", async () => {
    const ticket = await runChecks({
      scopes: { validate: { write: ['reports/**'] } },
      changes: { review: [['src/invoice.ts']] },
    })

    expect(ticket.calls.find((call) => call.step === 'review')).toMatchObject({
      writeScope: [],
      siblingScopes: ['reports/**'],
    })
    ticket.pass('review')
    ticket.pass('validate')
    await until(() => ticket.restored.length === 1)
    expect(ticket.restored).toEqual([['src/invoice.ts']])
    await until(() => ticket.started('implement') === 1 && ticket.started('review') === 2)
  })

  it('takes a new checkpoint for the lanes when the parallel step is entered again', async () => {
    const ticket = await runChecks({
      scopes: { validate: { write: ['reports/**'] } },
      changes: { review: [['src/invoice.ts']] },
    })

    ticket.pass('review')
    ticket.pass('validate')
    await until(() => ticket.started('review') === 2 && ticket.started('validate') === 2)

    const entry = ['checks', 'validate (given)', 'review (given)']
    expect(ticket.checkpoints).toEqual([...entry, ...entry])
    for (const lane of ['validate', 'review']) {
      expect(ticket.calls.filter((call) => call.step === lane)[1]).toMatchObject({ checkpoint: 'start' })
    }
  })

  it("restores a write outside every scope without touching the file of the sibling's scope", async () => {
    const ticket = await runChecks({
      scopes: scoped,
      changes: { validate: [['reports/a.md', 'notes/b.md', 'src/invoice.ts']] },
    })

    ticket.pass('validate')
    ticket.pass('review')
    await until(() => ticket.restored.length === 1)
    expect(ticket.restored).toEqual([['src/invoice.ts']])
    expect(ticket.saved).toEqual([{ paths: ['src/invoice.ts'] }])
  })

  it('checks a lane that ended only once its sibling ended too, and fails both with a write outside every scope', async () => {
    const ticket = await runChecks({
      scopes: scoped,
      checks: { onFail: { validate: 'implement', review: 'implement' } },
      changes: { validate: [['src/tmp.ts']], review: [['src/tmp.ts'], ['src/tmp.ts']] },
    })

    ticket.pass('review')
    await settle()
    expect(ticket.restored).toEqual([])
    ticket.pass('validate')

    await until(() => ticket.started('implement') === 2)
    const routed = ticket.calls.filter((call) => call.step === 'implement')[1]
    expect(routed?.failures?.map((failure) => [failure.step.id, failure.class])).toEqual([
      ['validate', 'out-of-scope-write'],
      ['review', 'out-of-scope-write'],
    ])
  })

  it('adds the files a human allowed to the write scope of a read-only lane when it runs again', async () => {
    const ticket = startTicket(
      parallelPipeline({ scopes: { validate: { write: ['reports/**'] } } }),
      fakeWorkingCopy({}).workingCopy,
    )
    await reachChecks(ticket)

    ticket.pass('review', { result: 'blocked' })
    await settle()
    ticket.actor.send({ type: 'allow', paths: ['src/invoice.ts'], by: 'Ada' })

    await until(() => ticket.started('review') === 2)
    expect(ticket.calls.filter((call) => call.step === 'review')[1]).toMatchObject({
      writeScope: ['src/invoice.ts'],
      siblingScopes: ['reports/**'],
    })
  })

  it('parks the ticket with the error of the checkpoint when the working copy cannot take it', async () => {
    const copy = fakeWorkingCopy({})
    const workingCopy: WorkingCopy = {
      ...copy.workingCopy,
      checkpoint: async () => {
        throw new Error('git stash failed')
      },
    }
    const ticket = startTicket(parallelPipeline({ scopes: scoped }), workingCopy)
    await until(() => ticket.started('implement') === 1)
    ticket.pass('implement')
    await waitFor(ticket.actor, (s) => isAt(s, 'ticket.BLOCK'), { timeout: 2000 })

    expect(ticket.actor.getSnapshot().context.blocked).toEqual({ step: 'validate', reason: 'git stash failed' })
    expect(ticket.started('validate')).toBe(0)
  })

  it('takes no checkpoint and checks nothing when no lane has a write scope', async () => {
    const ticket = await runChecks({ scopes: {}, changes: { validate: [['src/invoice.ts']] } })

    expect(ticket.calls.find((call) => call.step === 'validate')).not.toHaveProperty('writeScope')
    ticket.pass('validate')
    ticket.pass('review')
    await ticket.done()
    expect(ticket.checkpoints).toEqual([])
    expect(ticket.restored).toEqual([])
  })
})
