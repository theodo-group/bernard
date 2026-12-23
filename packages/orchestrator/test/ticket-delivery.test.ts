import { StepId } from '@bernard/contracts/ids'
import { fakeRecords, fakeRunner, fakeWorkingCopy, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, GATED_STEPS } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import type { AgentRequest, StepOutcome } from '#orchestrator/step/step.ts'
import { type FeatureActor, historyOf, oneTicket, resumed, start, startRecorded, ticketAt, until } from './helpers.ts'

const IMPLEMENTING = 'Implement the ticket.'

describe('ticket delivery', () => {
  type Steps = Record<string, Record<string, unknown>>
  function deliver(
    script: Record<string, Scripted[]>,
    {
      graph = { steps: GATED_STEPS },
      segments = {},
    }: { graph?: Record<string, unknown>; segments?: Record<string, unknown> } = {},
  ) {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: { segments, graphs: { ticket: graph } },
    })
    const runner = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }], ...script })
    return { actor: start(pipeline, runner.runner), steps: runner.steps, calls: runner.calls }
  }
  const withSteps = (steps: Steps) => ({ steps: { ...GATED_STEPS, ...steps } })
  /** A project that hands the reviewer's change requests back to the factory, then deploys the ticket. */
  const revising = (steps: Steps = {}) =>
    withSteps({
      'human-review': { gate: true, onPass: 'deploy', onChanges: 'apply-pr-feedback' },
      'apply-pr-feedback': { prompt: 'apply-pr-feedback', onPass: 'human-review' },
      deploy: { prompt: 'deploy', onPass: 'report' },
      ...steps,
    })
  const failed = (failureClass?: string, error?: string): Partial<StepOutcome> => ({
    result: 'failed',
    ...(failureClass !== undefined && { failureClass }),
    ...(error !== undefined && { error }),
  })
  const callsTo = (calls: AgentRequest[], step: string) => calls.filter((call) => call.ref.step === step)
  const implementing = (calls: AgentRequest[]) => calls.filter((call) => ['implement', 'fix'].includes(call.ref.step))
  const describes = (calls: AgentRequest[]) => calls.filter((call) => call.handoff === 'describe')
  const done = (actor: FeatureActor) => waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

  it('ends the ticket of the core’s default graph on ready-for-review, then runs the downstream', async () => {
    const { actor, steps, calls } = deliver({}, { graph: {} })
    await done(actor)
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'code-review', 'ready-for-review--describe'])
    expect(steps()).toEqual(['plan', 'tickets', 'ready-for-review--describe'])
    expect(describes(calls).map((call) => call.ref.actorId.ticket)).toEqual([id.FIRST_TICKET, undefined])
    expect(actor.getSnapshot().context).toMatchObject({ done: ['01'], merged: [], landed: [] })
  })

  it('runs the downstream only once every ticket that ends on merge has landed', async () => {
    const { actor, calls } = deliver(
      {},
      {
        graph: {
          steps: {
            implement: { prompt: 'implement', onPass: 'merge' },
            merge: { segment: 'merge', exits: { merged: 'DONE' } },
          },
        },
      },
    )
    await waitFor(actor, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(describes(calls)).toEqual([])
    expect(actor.getSnapshot().status).not.toBe('done')
    actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    await done(actor)
    expect(describes(calls).map((call) => call.ref.actorId.ticket)).toEqual([undefined])
    expect(actor.getSnapshot().context).toMatchObject({ done: ['01'], merged: ['01'], landed: ['01'] })
  })

  it('does not reach done while the downstream is failing', async () => {
    const { actor, calls } = deliver(
      { '01:describe': [{}], describe: Array(10).fill(failed(undefined, 'no title')) },
      { graph: {} },
    )
    await until(() => describes(calls).some((call) => call.ref.actorId.ticket === undefined))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(actor.getSnapshot().status).not.toBe('done')
    expect(actor.getSnapshot().context.done).toEqual(['01'])
  })

  it('runs a graph up to a gate, and ends the ticket when the team approves it', async () => {
    const { actor, steps } = deliver({})
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await done(actor)
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'code-review', 'pull-request', 'report'])
    expect(actor.getSnapshot().context).toMatchObject({ done: ['01'], merged: [] })
  })

  it('leaves the change requests of the default human review to the team', async () => {
    const { actor, steps } = deliver({})
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    const before = steps(id.FIRST_TICKET)
    actor.send({
      type: 'ticket',
      ticket: id.FIRST_TICKET,
      event: { type: 'gate.changesRequested', feedback: 'Rename it.' },
    })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })
    await done(actor)
    expect(steps(id.FIRST_TICKET)).toEqual([...before, 'report'])
    expect(actor.getSnapshot().context.merged).toEqual(['01'])
  })

  it('opens the PR with the remaining findings once the review is out of failures, and refills it', async () => {
    const { actor, steps, calls } = deliver(
      { 'code-review': [failed('major', 'two major findings'), failed('major', 'one major finding')] },
      { graph: withSteps({ 'code-review': { ...GATED_STEPS['code-review'], maxFailures: 1 } }) },
    )
    const humanReview = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET)).toEqual([
      'implement',
      'validate',
      'code-review',
      'apply-review',
      'code-review',
      'pull-request',
    ])
    expect(humanReview.context.failureCounts).toEqual({})
    expect(callsTo(calls, 'apply-review')[0]?.failures).toEqual([
      {
        step: { id: 'code-review', attempt: 1 },
        class: 'major',
        error: 'two major findings',
      },
    ])
    expect(callsTo(calls, 'pull-request')[0]?.failures).toEqual([
      {
        step: { id: 'code-review', attempt: 2 },
        class: 'major',
        error: 'one major finding',
        exhausted: true,
      },
    ])
  })

  describe('after an exhausted review', () => {
    const exhaustedReview = {
      step: { id: 'code-review', attempt: 1 },
      class: 'major',
      error: 'one blocker',
      exhausted: true,
    }
    const graph = (pullRequest: Record<string, unknown> = {}) =>
      revising({
        'code-review': { ...GATED_STEPS['code-review'], maxFailures: 0 },
        'pull-request': { prompt: 'pull-request', onPass: 'human-review', ...pullRequest },
      })
    const refusal = failed(undefined, 'blocker unfixed, nothing to land')

    it('keeps the exhausted review on each retry of the pull request, next to its own last failure', async () => {
      const { actor, calls } = deliver(
        { 'code-review': [failed('major', 'one blocker')], 'pull-request': [refusal, refusal] },
        { graph: graph() },
      )
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
      await done(actor)
      expect(callsTo(calls, 'pull-request').map(({ failures }) => failures)).toEqual([
        [exhaustedReview],
        [exhaustedReview, { step: { id: 'pull-request', attempt: 1 }, error: 'blocker unfixed, nothing to land' }],
        [exhaustedReview, { step: { id: 'pull-request', attempt: 2 }, error: 'blocker unfixed, nothing to land' }],
      ])
      expect(callsTo(calls, 'deploy')[0]?.failures).toBeUndefined()
    })

    it('keeps the exhausted review when a human retries the pull request parked out of failures', async () => {
      const { actor, calls } = deliver(
        { 'code-review': [failed('major', 'one blocker')], 'pull-request': [refusal, refusal] },
        { graph: graph({ maxFailures: 1 }) },
      )
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(callsTo(calls, 'pull-request')[2]).toMatchObject({
        ref: { attempt: 3 },
        failures: [exhaustedReview, { step: { id: 'pull-request', attempt: 2 } }],
      })
    })

    it('keeps the exhausted review when a resumed run retries the parked pull request', async () => {
      const pipeline = aPipeline({
        upstream: aLinearUpstream('plan'),
        delivery: { graphs: { ticket: graph({ maxFailures: 1 }) } },
      })
      const records = fakeRecords()
      const first = fakeRunner({
        ...oneTicket,
        'code-review': [failed('major', 'one blocker')],
        'pull-request': [refusal, refusal],
      })
      const run = await startRecorded(pipeline, { runner: first.runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.settled()
      run.machine.stop()

      const again = fakeRunner()
      const resumedRun = resumed(again.runner, { records })
      await ticketAt(resumedRun.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await resumedRun.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await until(() => again.calls.length > 0)
      expect(again.calls[0]).toMatchObject({
        ref: { step: 'pull-request', attempt: 3 },
        failures: [exhaustedReview, { step: { id: 'pull-request', attempt: 2 } }],
      })
      resumedRun.machine.stop()
    })
  })

  it('runs a ticket through a segment, with the failure budget counted per call', async () => {
    const segments = {
      checked: {
        start: 'check',
        exits: ['ok'],
        steps: { check: { prompt: 'check', onPass: 'ok', onExhausted: 'ok' } },
      },
    }
    const steps: Steps = {
      implement: { prompt: 'implement', onPass: 'first' },
      first: { segment: 'checked', exits: { ok: 'second' } },
      second: { segment: 'checked', exits: { ok: 'report' } },
      report: { prompt: 'report', onPass: 'DONE' },
    }
    const { actor, steps: ran } = deliver(
      { check: [failed(), failed(), failed(), failed()] },
      { graph: { steps, maxFailures: 1 }, segments },
    )
    await done(actor)
    expect(ran(id.FIRST_TICKET)).toEqual([
      'implement',
      'first--check',
      'first--check',
      'second--check',
      'second--check',
      'report',
    ])
  })

  it('asks each step for the handoff it names, or the one of its own name, whatever prompt it runs, and a ticket step in its graph', async () => {
    const pipeline = aPipeline({
      upstream: {
        start: 'plan',
        steps: {
          plan: { prompt: 'plan', handoff: 'plan', onPass: 'tickets' },
          tickets: { prompt: 'tickets', onPass: 'DELIVER' },
        },
      },
      delivery: {
        segments: {
          review: {
            start: 'check',
            exits: ['done'],
            steps: {
              check: { prompt: 'code-review', onPass: 'verify', handoff: 'verdict' },
              verify: { prompt: 'validate', onPass: 'done' },
            },
          },
        },
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'fix', handoff: 'validate' },
              fix: { prompt: 'implement', onPass: 'review' },
              review: { segment: 'review', exits: { done: 'report' } },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const { runner, calls } = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }] })
    await done(start(pipeline, runner))
    expect(calls.map(({ ref, graph, handoff }) => ({ step: ref.step, graph, handoff }))).toEqual([
      { step: 'plan', handoff: 'plan' },
      { step: 'tickets', handoff: 'tickets' },
      { step: 'implement', graph: 'ticket', handoff: 'validate' },
      { step: 'fix', graph: 'ticket', handoff: 'fix' },
      { step: 'review--check', graph: 'ticket', handoff: 'verdict' },
      { step: 'review--verify', graph: 'ticket', handoff: 'verify' },
      { step: 'report', graph: 'ticket', handoff: 'report' },
      { step: 'ready-for-review--describe', handoff: 'describe' },
    ])
  })

  it('blocks a ticket whose validation stays red, then resumes at implementation on retry, refilled', async () => {
    const { actor, steps, calls } = deliver(
      { validate: [failed('row-count'), failed('row-count'), failed('row-count')] },
      { graph: { steps: GATED_STEPS, maxFailures: 1 } },
    )
    const blocked = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'implement', 'validate'])
    expect(historyOf(blocked, 'validate').map((attempt) => [attempt.attempt, attempt.result])).toEqual([
      [1, 'failed'],
      [2, 'failed'],
    ])

    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    const humanReview = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET).slice(4)).toEqual([
      'implement',
      'validate',
      'implement',
      'validate',
      'code-review',
      'pull-request',
    ])
    expect(callsTo(calls, 'implement')[2]).toMatchObject({
      ref: { attempt: 3 },
      failures: [{ step: { id: 'validate' }, class: 'row-count' }],
    })
    expect(historyOf(humanReview, 'validate').map((attempt) => attempt.attempt)).toEqual([1, 2, 3, 4])
  })

  it('sends a pull-request that stays failed, with ci-red, to BLOCK', async () => {
    const { actor, steps, calls } = deliver({
      'pull-request': [
        failed('ci-red', 'lint is red'),
        failed('ci-red', 'lint is red'),
        failed('ci-red', 'lint is red'),
      ],
    })
    const blocked = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(steps(id.FIRST_TICKET).filter((step) => step === 'pull-request')).toHaveLength(3)
    expect(historyOf(blocked, 'pull-request')).toHaveLength(3)
    expect(historyOf(blocked, 'pull-request').every((attempt) => attempt.result === 'failed')).toBe(true)
    expect(callsTo(calls, 'pull-request')[1]?.failures).toMatchObject([{ class: 'ci-red', error: 'lint is red' }])
  })

  it('parks a blocked pull-request until a human retries it, never going on to the human review', async () => {
    const { actor, steps } = deliver({ 'pull-request': [{ result: 'blocked', failureClass: 'runner-down' }] })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'pull-request.blocked' })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'code-review', 'pull-request'])
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'code-review', 'pull-request', 'pull-request'])
  })

  it('resumes after BLOCK at the step itself when it was running itself again', async () => {
    const { actor, steps, calls } = deliver(
      { implement: [failed('type-error'), failed('type-error')] },
      { graph: { steps: GATED_STEPS, maxFailures: 1 } },
    )
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET).slice(0, 4)).toEqual(['implement', 'implement', 'implement', 'validate'])
    expect(callsTo(calls, 'implement')[2]?.failures).toEqual([
      {
        step: { id: 'implement', attempt: 2 },
        class: 'type-error',
      },
    ])
  })

  it('refills a step when it passes', async () => {
    const steps: Steps = {
      implement: { prompt: 'implement', onPass: 'validate' },
      validate: { prompt: 'validate', onPass: 'review', onFail: 'implement' },
      review: { prompt: 'review', onPass: 'report', onFail: 'implement' },
      report: { prompt: 'report', onPass: 'DONE' },
    }
    const { actor, steps: ran } = deliver(
      { validate: [failed(), { result: 'passed' }, failed()], review: [failed()] },
      { graph: { steps, maxFailures: 1 } },
    )
    await done(actor)
    expect(ran(id.FIRST_TICKET)).toEqual([
      'implement',
      'validate',
      'implement',
      'validate',
      'review',
      'implement',
      'validate',
      'implement',
      'validate',
      'review',
      'report',
    ])
  })

  it('goes on to DONE when a step is out of failures', async () => {
    const steps: Steps = {
      implement: { prompt: 'implement', onPass: 'smoke-test' },
      'smoke-test': { prompt: 'smoke-test', onPass: 'report', onExhausted: 'report', maxFailures: 0 },
      report: { prompt: 'report', onPass: 'DONE' },
    }
    const { actor, steps: ran } = deliver({ 'smoke-test': [failed('flaky')] }, { graph: { steps } })
    await done(actor)
    expect(ran(id.FIRST_TICKET)).toEqual(['implement', 'smoke-test', 'report'])
  })

  it('routes a failure by its class, and reruns the step for an unmapped class', async () => {
    const steps: Steps = {
      implement: { prompt: 'implement', onPass: 'deploy' },
      deploy: { prompt: 'deploy', onPass: 'report', onFail: { 'ci-red': 'repair', conflict: 'rebase' } },
      repair: { prompt: 'repair', onPass: 'deploy' },
      rebase: { prompt: 'rebase', onPass: 'deploy' },
      report: { prompt: 'report', onPass: 'DONE' },
    }
    const {
      actor,
      steps: ran,
      calls,
    } = deliver(
      { deploy: [failed('ci-red', 'lint is red'), failed('conflict'), failed('flaky-forge')] },
      { graph: { steps, maxFailures: 3 } },
    )
    await done(actor)
    expect(ran(id.FIRST_TICKET)).toEqual([
      'implement',
      'deploy',
      'repair',
      'deploy',
      'rebase',
      'deploy',
      'deploy',
      'report',
    ])
    expect(callsTo(calls, 'repair')[0]?.failures).toEqual([
      {
        step: { id: 'deploy', attempt: 1 },
        class: 'ci-red',
        error: 'lint is red',
      },
    ])
    expect(callsTo(calls, 'deploy').at(-1)?.failures).toEqual([
      {
        step: { id: 'deploy', attempt: 3 },
        class: 'flaky-forge',
      },
    ])
  })

  it('reruns a step that names itself in onFail, and counts its failures', async () => {
    const { actor, steps } = deliver(
      { validate: [failed('row-count'), failed('row-count'), failed('row-count')] },
      {
        graph: withSteps({
          validate: {
            prompt: 'validate',
            onPass: 'code-review',
            onFail: { default: 'implement', 'row-count': 'validate' },
          },
        }),
      },
    )
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'validate', 'validate'])
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET).slice(4)).toEqual(['validate', 'code-review', 'pull-request'])
  })

  it('tells a step the failure classes its onFail routes apart, and no other', async () => {
    const { actor, calls } = deliver(
      {},
      {
        graph: withSteps({
          validate: {
            prompt: 'validate',
            onPass: 'code-review',
            onFail: { default: 'implement', 'row-count': 'validate', 'out-of-scope-write': 'implement' },
          },
        }),
      },
    )
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(callsTo(calls, 'validate')[0]?.failureClasses).toEqual(['row-count'])
    expect(callsTo(calls, 'implement')[0]?.failureClasses).toBeUndefined()
  })

  it('parks a blocked step without spending its failures, until a human retries it', async () => {
    const { actor, steps } = deliver({ validate: [{ result: 'blocked', failureClass: 'no-dataset' }] })
    const blocked = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'validate.blocked' })
    expect(blocked.context.failureCounts).toEqual({})
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate'])

    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'validate', 'code-review', 'pull-request'])
  })

  it('revises with the feedback of the gate, and clears it once the revision passes', async () => {
    const { actor, calls } = deliver({ 'apply-pr-feedback': [failed('lint')] }, { graph: revising() })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({
      type: 'ticket',
      ticket: id.FIRST_TICKET,
      event: { type: 'gate.changesRequested', feedback: 'Rename it.' },
    })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await done(actor)

    expect(callsTo(calls, 'apply-pr-feedback').map(({ feedback }) => feedback)).toEqual(['Rename it.', 'Rename it.'])
    expect(callsTo(calls, 'deploy')[0]?.feedback).toBeUndefined()
  })

  const requestChanges = (actor: FeatureActor, feedback: string) =>
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.changesRequested', feedback } })
  const ciDetour = revising({
    'apply-pr-feedback': { prompt: 'apply-pr-feedback', onPass: 'human-review', onFail: { 'ci-red': 'repair-ci' } },
    'repair-ci': { prompt: 'repair-ci', onPass: 'apply-pr-feedback' },
  })

  it('withholds the feedback from a step the revision fails over to', async () => {
    const { actor, calls } = deliver({ 'apply-pr-feedback': [failed('ci-red')] }, { graph: ciDetour })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    requestChanges(actor, 'Rename it.')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(callsTo(calls, 'repair-ci').map(({ feedback }) => feedback)).toEqual([undefined])
  })

  it('gives the feedback back to the revision when it runs again after a detour that passed', async () => {
    const { actor, calls } = deliver({ 'apply-pr-feedback': [failed('ci-red')] }, { graph: ciDetour })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    requestChanges(actor, 'Rename it.')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(callsTo(calls, 'apply-pr-feedback').map(({ feedback }) => feedback)).toEqual(['Rename it.', 'Rename it.'])
  })

  it('clears the feedback when the gate approves a revision that came back without passing', async () => {
    const { actor, calls } = deliver(
      { 'apply-pr-feedback': [failed()], deploy: [{ result: 'blocked' }] },
      {
        graph: revising({
          'apply-pr-feedback': { prompt: 'apply-pr-feedback', onPass: 'human-review', onFail: 'human-review' },
        }),
      },
    )
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    requestChanges(actor, 'Rename it.')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    const blocked = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'deploy.blocked' })
    expect(callsTo(calls, 'deploy').map(({ feedback }) => feedback)).toEqual([undefined])
    expect(blocked.context.steps[StepId.parse('apply-pr-feedback')]?.feedback).toBeUndefined()
  })

  it('sends the feedback to the step the gate names, not to another step running the same prompt', async () => {
    const steps: Steps = {
      implement: { prompt: IMPLEMENTING, onPass: 'review' },
      review: { gate: true, onPass: 'report', onChanges: 'fix' },
      report: { prompt: 'report', onPass: 'DONE' },
      fix: { prompt: IMPLEMENTING, onPass: 'review', onFail: 'implement' },
    }
    const { actor, calls } = deliver({ implement: [{}], fix: [failed()] }, { graph: { steps } })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'review' })
    requestChanges(actor, 'Rename it.')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'review' })
    // implement, then fix, which fails over to implement while the feedback is still pending.
    expect(implementing(calls).map(({ ref, feedback }) => [ref.step, feedback])).toEqual([
      ['implement', undefined],
      ['fix', 'Rename it.'],
      ['implement', undefined],
    ])
  })

  it('revises with the latest feedback only, round after round', async () => {
    const { actor, calls } = deliver({}, { graph: revising() })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    requestChanges(actor, 'A')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    requestChanges(actor, 'B')
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(callsTo(calls, 'apply-pr-feedback').map(({ feedback }) => feedback)).toEqual(['A', 'B'])
  })

  it('approves a decide-and-log gate without a human, and logs it', async () => {
    const { actor } = deliver(
      { deploy: [{ result: 'blocked', failureClass: 'protected-branch' }] },
      {
        graph: withSteps({
          'human-review': { gate: true, onPass: 'deploy', policy: 'decide-and-log' },
          deploy: { prompt: 'deploy', onPass: 'report' },
        }),
      },
    )
    const blocked = await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'deploy.blocked' })
    expect(blocked.context.decisions).toEqual([
      {
        step: 'human-review',
        ticket: id.FIRST_TICKET,
        kind: 'auto-approval',
        detail: 'approved without a human, per the gate policy',
      },
    ])
  })

  it('runs one prompt from two steps, each with its own edges, history and write scope', async () => {
    const steps: Steps = {
      implement: { prompt: IMPLEMENTING, onPass: 'validate' },
      validate: { prompt: 'validate', onPass: 'report', onFail: 'fix' },
      report: { prompt: 'report', onPass: 'DONE' },
      fix: { prompt: IMPLEMENTING, onPass: 'validate' },
    }
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      scopes: { implement: { write: ['src/**'] }, fix: { write: ['test/**'] } },
      delivery: { graphs: { ticket: { steps } } },
    })
    const { runner, calls } = fakeRunner({
      tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }],
      validate: [failed()],
    })
    const { workingCopy } = fakeWorkingCopy({})
    const actor = start(pipeline, { ...runner, workingCopy })
    await done(actor)

    const implement = implementing(calls)
    expect(implement.map(({ ref, writeScope }) => ({ attempt: ref.attempt, writeScope }))).toEqual([
      { attempt: 1, writeScope: ['src/**'] },
      { attempt: 1, writeScope: ['test/**'] },
    ])
    expect(implement[1]?.failures).toEqual([{ step: { id: 'validate', attempt: 1 } }])
  })
})
