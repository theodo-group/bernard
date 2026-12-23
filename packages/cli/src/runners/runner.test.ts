import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, StepId, type TicketId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { createFeatureMachine } from '@bernard/orchestrator/feature/feature'
import { type FeatureView, featureView } from '@bernard/orchestrator/status/status'
import type { StepRequest, StepRun } from '@bernard/orchestrator/step/step'
import { fakeRunner, type Scripted } from '@bernard/testing/doubles'
import { aFeature, aLinearUpstream } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aDecision } from '@bernard/testing/step'
import { aBlockedTicket, aRunningTicket } from '@bernard/testing/ticket'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { ticketsToPark, withHandoffDirs } from './runner.ts'

describe('handoff directories', () => {
  it('points a step sent back by a failure to the failed attempt’s handoff', async () => {
    const pipeline = PipelineSchema.parse({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'Do the step.', onPass: 'validate' },
              validate: { prompt: 'Do the step.', onPass: 'report', onFail: 'implement' },
              report: { prompt: 'Do the step.', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const requests: StepRequest[] = []
    let validations = 0
    const actor = createActor(
      createFeatureMachine(pipeline, {
        runner: {
          run: async (request): Promise<StepRun> => {
            const step = withHandoffDirs('docs/features', request)
            requests.push(step)
            if (step.ref.step === 'tickets') {
              return {
                outcome: { result: 'passed', decisions: [], tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] },
              }
            }
            if (step.ref.step === 'validate' && ++validations === 1) {
              return { outcome: { result: 'failed', decisions: [] } }
            }
            return { outcome: { result: 'passed', decisions: [] } }
          },
        },
      }),
      { input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline } },
    ).start()
    await waitFor(actor, (snapshot) => snapshot.status === 'done', { timeout: 2000 })

    const implement = requests.filter((request) => request.ref.step === 'implement')
    expect(implement.map(({ ref, handoffDir, failures }) => ({ attempt: ref.attempt, handoffDir, failures }))).toEqual([
      { attempt: 1, handoffDir: 'docs/features/invoices/.pipeline/01/implement-1', failures: undefined },
      {
        attempt: 2,
        handoffDir: 'docs/features/invoices/.pipeline/01/implement-2',
        failures: [
          { step: { id: 'validate', attempt: 1 }, handoffDir: 'docs/features/invoices/.pipeline/01/validate-1' },
        ],
      },
    ])
  })

  it('gives a command step the handoff directory of its attempt, like a skill step', () => {
    const request: StepRequest = {
      ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), { step: StepId.parse('lint'), attempt: 2 }),
      command: 'pnpm lint',
      timeout: 600_000,
      branch: BranchName.parse('ticket/invoices-01'),
      baseBranch: BranchName.parse('feat/invoices'),
    }
    expect(withHandoffDirs('docs/features', request)).toMatchObject({
      command: 'pnpm lint',
      handoffDir: 'docs/features/invoices/.pipeline/01/lint-2',
    })
  })

  it('points a step reached after an exhausted step to that step’s handoff, next to its own failed attempt’s', () => {
    const request: StepRequest = {
      ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), { step: StepId.parse('lint'), attempt: 2 }),
      command: 'pnpm lint',
      timeout: 600_000,
      branch: BranchName.parse('ticket/invoices-01'),
      baseBranch: BranchName.parse('feat/invoices'),
      failures: [
        { step: { id: StepId.parse('code-review'), attempt: 3 }, exhausted: true },
        { step: { id: StepId.parse('lint'), attempt: 1 } },
      ],
    }
    expect(withHandoffDirs('docs/features', request)).toMatchObject({
      failures: [
        { handoffDir: 'docs/features/invoices/.pipeline/01/code-review-3' },
        { handoffDir: 'docs/features/invoices/.pipeline/01/lint-1' },
      ],
    })
  })

  it('gives each attempt of a command step in a ticket graph its own handoff directory, which the step it sends back to is pointed at', async () => {
    const pipeline = PipelineSchema.parse({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'Do the step.', onPass: 'lint' },
              lint: { command: 'pnpm lint', onPass: 'report', onFail: 'implement' },
              report: { prompt: 'Do the step.', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const requests: StepRequest[] = []
    let lints = 0
    const actor = createActor(
      createFeatureMachine(pipeline, {
        runner: {
          run: async (request): Promise<StepRun> => {
            const step = withHandoffDirs('docs/features', request)
            requests.push(step)
            if (step.ref.step === 'tickets') {
              return {
                outcome: { result: 'passed', decisions: [], tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] },
              }
            }
            if (step.ref.step === 'lint' && ++lints === 1) {
              return { outcome: { result: 'failed', decisions: [] } }
            }
            return { outcome: { result: 'passed', decisions: [] } }
          },
        },
      }),
      { input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline } },
    ).start()
    await waitFor(actor, (snapshot) => snapshot.status === 'done', { timeout: 2000 })

    const lint = requests.filter((request) => request.ref.step === 'lint')
    expect(lint.map(({ ref, handoffDir }) => ({ attempt: ref.attempt, handoffDir }))).toEqual([
      { attempt: 1, handoffDir: 'docs/features/invoices/.pipeline/01/lint-1' },
      { attempt: 2, handoffDir: 'docs/features/invoices/.pipeline/01/lint-2' },
    ])
    const implement = requests.filter((request) => request.ref.step === 'implement')
    expect(implement[1]?.failures).toMatchObject([
      {
        step: { id: 'lint', attempt: 1 },
        handoffDir: 'docs/features/invoices/.pipeline/01/lint-1',
      },
    ])
  })

  it('keeps the handoffs of two steps that run the same prompt apart', async () => {
    const pipeline = PipelineSchema.parse({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'Do the step.', onPass: 'validate' },
              validate: { prompt: 'Do the step.', onPass: 'check' },
              check: { prompt: 'Do the step.', onPass: 'report', onFail: 'implement' },
              report: { prompt: 'Do the step.', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const requests: StepRequest[] = []
    let checks = 0
    const actor = createActor(
      createFeatureMachine(pipeline, {
        runner: {
          run: async (request): Promise<StepRun> => {
            const step = withHandoffDirs('docs/features', request)
            requests.push(step)
            if (step.ref.step === 'tickets') {
              return {
                outcome: { result: 'passed', decisions: [], tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] },
              }
            }
            if (step.ref.step === 'check' && ++checks === 1) {
              return { outcome: { result: 'failed', decisions: [] } }
            }
            return { outcome: { result: 'passed', decisions: [] } }
          },
        },
      }),
      { input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline } },
    ).start()
    await waitFor(actor, (snapshot) => snapshot.status === 'done', { timeout: 2000 })

    const ticket = requests.filter((request) => request.ref.actorId.ticket === '01')
    expect(
      ticket.slice(0, 4).map((request) => ({
        step: request.ref.step,
        handoffDir: request.handoffDir,
      })),
    ).toEqual([
      { step: 'implement', handoffDir: 'docs/features/invoices/.pipeline/01/implement-1' },
      { step: 'validate', handoffDir: 'docs/features/invoices/.pipeline/01/validate-1' },
      { step: 'check', handoffDir: 'docs/features/invoices/.pipeline/01/check-1' },
      { step: 'implement', handoffDir: 'docs/features/invoices/.pipeline/01/implement-2' },
    ])
    expect(ticket[3]?.failures).toMatchObject([{ handoffDir: 'docs/features/invoices/.pipeline/01/check-1' }])
  })
})

describe('a ticket that waits on a human', () => {
  /** The tickets to park once the feature's ticket 01 settles, its steps scripted per skill, on its one graph. */
  async function parkedAt(
    steps: Record<string, unknown>,
    {
      script,
      settled,
    }: { script: Record<string, Scripted[]>; settled: (ticket: FeatureView['tickets'][number]) => boolean },
  ) {
    const pipeline = PipelineSchema.parse({
      upstream: aLinearUpstream('plan'),
      delivery: { graphs: { ticket: { steps, maxFailures: 1 } } },
    })
    const { runner } = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }], ...script })
    const actor = createActor(createFeatureMachine(pipeline, { runner }), {
      input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline },
    }).start()
    // Warning: polled, as the feature's actor emits no snapshot when only its ticket's actor moves.
    const view = () => featureView(id.FEATURE, actor.getSnapshot())
    for (let tick = 0; !view().tickets.some(settled); tick += 1) {
      if (tick > 200) {
        throw new Error(`ticket 01 never settled: ${JSON.stringify(view().tickets)}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return ticketsToPark(view(), { parked: new Set(), busy: new Set() })
  }

  it('frees the workspace of a ticket at a gate that blocks', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'human-review' },
      'human-review': { gate: true, onPass: 'report' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }

    expect(await parkedAt(steps, { script: {}, settled: (t) => t.state === 'waiting' && t.on === 'human' })).toEqual([
      id.FIRST_TICKET,
    ])
  })

  it('frees the workspace of a ticket waiting on its decisions', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'report' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }
    const asks = { implement: [{ decisions: [aDecision()] }] }

    expect(
      await parkedAt(steps, { script: asks, settled: (t) => t.state === 'waiting' && t.on === 'answers' }),
    ).toEqual([id.FIRST_TICKET])
  })

  it('frees the workspace of a ticket out of failures, waiting for a retry', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'report', onFail: 'implement' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }
    const fails = { implement: [{ result: 'failed' as const }, { result: 'failed' as const }] }

    expect(await parkedAt(steps, { script: fails, settled: (t) => t.state === 'waiting' && t.on === 'retry' })).toEqual(
      [id.FIRST_TICKET],
    )
  })

  it('frees the workspace of a ticket whose step returned blocked', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'report' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }
    const blocked = { implement: [{ result: 'blocked' as const }] }

    expect(
      await parkedAt(steps, { script: blocked, settled: (t) => t.state === 'waiting' && t.on === 'retry' }),
    ).toEqual([id.FIRST_TICKET])
  })

  it('keeps the workspace of a ticket whose failed step runs again', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'report', onFail: 'implement' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }
    const retried = { implement: [{ result: 'failed' as const }, 'hang' as const] }

    expect(
      await parkedAt(steps, { script: retried, settled: (t) => t.state === 'running' && t.attempt === 2 }),
    ).toEqual([])
  })

  it('keeps the workspace of a ticket past a gate that decides and logs', async () => {
    const steps = {
      implement: { prompt: 'Do the step.', onPass: 'human-review' },
      'human-review': { gate: true, onPass: 'validate', policy: 'decide-and-log' },
      validate: { prompt: 'Do the step.', onPass: 'report' },
      report: { prompt: 'Do the step.', onPass: 'DONE' },
    }

    expect(
      await parkedAt(steps, {
        script: { validate: ['hang'] },
        settled: (t) => t.state === 'running' && t.step === 'validate',
      }),
    ).toEqual([])
  })

  it('frees the workspace once per wait, and again at the next wait', () => {
    const parked = new Set<TicketId>()
    const waiting = aFeature({ tickets: [aBlockedTicket()] })

    const first = ticketsToPark(waiting, { parked: parked, busy: new Set() })
    const still = ticketsToPark(waiting, { parked: parked, busy: new Set() })
    ticketsToPark(aFeature({ tickets: [aRunningTicket()] }), { parked: parked, busy: new Set() })
    const again = ticketsToPark(waiting, { parked: parked, busy: new Set() })

    expect([first, still, again]).toEqual([[id.FIRST_TICKET], [], [id.FIRST_TICKET]])
  })

  it('keeps the workspace while its record replays, and frees it once only the feature’s replays', () => {
    const parked = new Set<TicketId>()
    const waiting = aFeature({ tickets: [aBlockedTicket()] })

    const replaying = ticketsToPark(waiting, { parked: parked, busy: new Set([id.FIRST_TICKET]) })
    const replayed = ticketsToPark(waiting, { parked: parked, busy: new Set(['feature']) })

    expect([replaying, replayed]).toEqual([[], [id.FIRST_TICKET]])
  })
})
