import { ActorId } from '@bernard/contracts/actor-id'
import { branchNamingOf, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName, StepId, type TicketId } from '@bernard/contracts/ids'
import { fakeRecords, fakeRunner, fakeWorkingCopy } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, REVIEWED_UPSTREAM, recordedPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aDecision, anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import type { StepRunner, WorkingCopy } from '#orchestrator/ports.ts'
import { RecordDivergence } from '#orchestrator/record/divergence.ts'
import type { RecordLine } from '#orchestrator/record/layout.ts'
import { observeFeature } from '#orchestrator/record/observe.ts'
import { replayed, resumeFeature, startFeature } from '#orchestrator/record/record.ts'
import type { WaitingView } from '#orchestrator/status/standing.ts'
import { isAt, pipelineSnapshot, waitingOf } from '#orchestrator/status/status.ts'
import { at, oneTicket, resumed, settle, startRecorded, TWO_TICKETS, ticketAt, until } from './helpers.ts'

async function recordedCrashAndRerun() {
  const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
  const records = fakeRecords()
  const run = await startRecorded(pipeline, {
    runner: fakeRunner({ ...oneTicket, implement: [new Error('the session died')] }).runner,
    records,
  })
  await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
  await run.settled()
  run.machine.stop()
  const implemented = records
    .lines('01')
    .filter((line) => line.kind === 'crash' || (line.kind === 'result' && line.step === 'implement'))
  expect(implemented.map((line) => [line.kind, 'attempt' in line && line.attempt])).toEqual([
    ['crash', 1],
    ['result', 2],
  ])
  return { records }
}

const INTERACTIVE_PLAN = {
  start: 'plan',
  steps: {
    plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'tickets' },
    tickets: { prompt: 'tickets', onPass: 'DELIVER' },
  },
}

const AUTO_APPROVED_PLAN = {
  start: 'plan',
  steps: {
    plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'plan-review' },
    'plan-review': { gate: true, policy: 'decide-and-log', onPass: 'tickets' },
    tickets: { prompt: 'tickets', onPass: 'DELIVER' },
  },
}

describe('writing a feature’s record', () => {
  it('opens the feature’s record with the pipeline the run started on', async () => {
    const pipeline = aPipeline({ upstream: REVIEWED_UPSTREAM })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner().runner, records })
    await at(run.machine, 'spec-review')
    expect(records.lines('feature')[0]).toEqual({ kind: 'start', name: 'bugfix', pipeline: recordedPipeline(pipeline) })
  })

  it('passes a gate on an approval', async () => {
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records: fakeRecords(),
    })
    await at(run.machine, 'spec-review')
    await run.send({ type: 'gate.approved' })
    await at(run.machine, 'plan.with-human')
    run.machine.stop()
  })

  it('passes a gate on a merge', async () => {
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records: fakeRecords(),
    })
    await at(run.machine, 'spec-review')
    await run.send({ type: 'pr.merged' })
    await at(run.machine, 'plan.with-human')
    run.machine.stop()
  })

  it('passes an interactive step on the completion of the human, with no approval after it', async () => {
    const pipeline = aPipeline({ upstream: INTERACTIVE_PLAN })
    const run = await startRecorded(pipeline, { runner: fakeRunner(oneTicket).runner, records: fakeRecords() })
    await at(run.machine, 'plan.with-human')
    await run.send({ type: 'step.completed', outcome: anOutcome() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    run.machine.stop()
  })

  it('records every human event, and each decision once', async () => {
    const pipeline = aPipeline({ upstream: AUTO_APPROVED_PLAN })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(oneTicket).runner, records })
    await at(run.machine, 'plan.with-human')
    await run.send({ type: 'step.completed', outcome: anOutcome() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await waitFor(run.machine, (s) => s.status === 'done', { timeout: 2000 })
    await settle()

    expect(records.lines('feature').map((line) => line.kind)).toEqual([
      'start',
      'event',
      'decision',
      'result',
      'result',
      'result',
      'result',
    ])
    expect(records.lines('01').filter((line) => line.kind === 'event')).toEqual([
      { kind: 'event', event: { type: 'gate.approved' } },
    ])
  })

  it('sends the lines of a ticket to the record of the ticket', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const actorIds: ActorId[] = []
    const records = fakeRecords()
    const append = async (actorId: ActorId, line: RecordLine) => {
      actorIds.push(actorId)
      await records.append(actorId, line)
    }
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline,
      runner: fakeRunner(oneTicket).runner,
      append,
    })
    run.machine.start()
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()

    const ticketActorIds = actorIds.filter((actorId) => actorId.ticket !== undefined)
    expect(ticketActorIds.length).toBeGreaterThan(0)
    expect(ticketActorIds).toEqual(ticketActorIds.map(() => ({ feature: id.FEATURE, ticket: id.FIRST_TICKET })))
  })

  it('stops the run, and writes no more lines, once a line of a record is not written', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
    })
    const records = fakeRecords()
    const append = async (actorId: ActorId, line: RecordLine) => {
      if (line.kind === 'result' && line.step === 'plan') {
        throw new Error('ssh: handshake failed')
      }
      await records.append(actorId, line)
    }
    const { runner, calls } = fakeRunner()
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline,
      runner,
      append,
    })
    run.machine.start()
    await until(() => run.machine.getSnapshot().status === 'stopped')
    await settle()

    expect(run.divergence()?.message).toBe("a result line of feature's record was not written: ssh: handshake failed")
    expect(calls.map((request) => request.ref.step)).toEqual(['plan'])
    expect(records.lines('feature').map((line) => line.kind)).toEqual(['start'])
  })
})

describe('resuming a feature', () => {
  it('reads back the name of the pipeline the feature started on', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records,
    })
    await at(run.machine, 'spec-review')
    run.machine.stop()

    const again = resumed(fakeRunner().runner, { records })
    expect(again.name).toBe('bugfix')
    again.machine.stop()
  })

  it('keeps the start line, and the factory it holds, as the feature started', async () => {
    const records = fakeRecords()
    const factory = { version: '0.4.0', overlay: '3f2a9c0d1e4b5a6978a1b2c3d4e5f60718293a4b' }
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: REVIEWED_UPSTREAM }),
      factory,
      runner: fakeRunner().runner,
      append: records.append,
    })
    run.machine.start()
    await at(run.machine, 'spec-review')
    run.machine.stop()
    const [started] = records.lines('feature')
    expect(started).toMatchObject({ kind: 'start', factory })

    const again = resumed(fakeRunner().runner, { records })
    await at(again.machine, 'spec-review')
    await again.send({ type: 'gate.approved' })
    await again.settled()
    again.machine.stop()
    expect(records.lines('feature').filter((line) => line.kind === 'start')).toEqual([started])
  })

  it('replays recorded answers, and reruns the step with them', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const decision = aDecision()
    const answers = new Map([[decision.id, 'USD']])
    const records = fakeRecords()
    const asking = fakeRunner({ plan: [{ decisions: [decision] }, 'hang'] })
    const run = await startRecorded(pipeline, { runner: asking.runner, records })
    await at(run.machine, 'plan.awaitingAnswers')
    await run.send({ type: 'decisions.answered', answers })
    await until(() => asking.calls.length === 2)
    run.machine.stop()

    const again = fakeRunner()
    const resumedRun = resumed(again.runner, { records })
    await until(() => again.calls.length > 0)
    expect(again.calls[0]).toMatchObject({ ref: { step: 'plan' }, answers })
    resumedRun.machine.stop()
  })

  it('replays kept decisions, and goes on past the step without running it again', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const asking = fakeRunner({ plan: [{ decisions: [aDecision()] }], tickets: ['hang'] })
    const run = await startRecorded(pipeline, { runner: asking.runner, records })
    await at(run.machine, 'plan.awaitingAnswers')
    await run.send({ type: 'decisions.confirmed' })
    await until(() => asking.calls.length === 2)
    run.machine.stop()

    const again = fakeRunner({ tickets: ['hang'] })
    const resumedRun = resumed(again.runner, { records })
    await until(() => again.calls.length > 0)
    expect(again.calls.map(({ ref }) => ref.step)).toEqual(['tickets'])
    expect(records.lines('feature').filter((line) => line.kind === 'decision')).toEqual([
      expect.objectContaining({ decision: expect.objectContaining({ step: 'plan', status: 'confirmed' }) }),
    ])
    resumedRun.machine.stop()
  })

  it('base branch: a resumed feature sends the base its first line recorded', async () => {
    const pipeline = aPipeline({ baseBranch: 'develop', upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()
    expect(records.lines('feature')[0]).toMatchObject({ kind: 'start', pipeline: { baseBranch: 'develop' } })

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.length).toBeGreaterThan(0)
    expect(new Set(calls.map((call) => call.featureBase))).toEqual(new Set(['develop']))
  })

  it('resumes a feature stopped at a gate without running a step again', async () => {
    const pipeline = aPipeline({ upstream: REVIEWED_UPSTREAM })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner().runner, records })
    await at(run.machine, 'spec-review')
    await run.send({ type: 'gate.changesRequested', feedback: 'Split the second use case.' })
    await waitFor(run.machine, (s) => isAt(s, 'spec-review') && s.context.history.length === 3)
    run.machine.stop()

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    await at(again.machine, 'spec-review')
    await settle()
    expect(calls).toEqual([])
    expect(again.replaying()).toEqual([])
    expect(again.machine.getSnapshot().context.history.map((attempt) => `${attempt.step} #${attempt.attempt}`)).toEqual(
      ['research #1', 'spec #1', 'spec #2'],
    )

    await again.send({ type: 'pr.merged' })
    await at(again.machine, 'plan.with-human')
  })

  it('replays a record whose lines hold usage to the same outcome as one whose lines hold none', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const session = { usage: { durationMs: 1200, inputTokens: 10 }, model: 'claude-opus-5-5', effort: 'high' } as const
    const replayedWith = async (withSession: boolean) => {
      const records = fakeRecords()
      const { runner: inner } = fakeRunner(oneTicket)
      const recorded: StepRunner = {
        run: async (request, options) => ({ ...(await inner.run(request, options)), ...(withSession && { session }) }),
      }
      const run = await startRecorded(pipeline, { runner: recorded, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await run.settled()
      run.machine.stop()
      const { runner, calls } = fakeRunner()
      const again = resumed(runner, { records })
      const ticket = await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await settle()
      again.machine.stop()
      return { calls, divergence: again.divergence(), history: ticket.context.history, records }
    }

    const without = await replayedWith(false)
    const withUsage = await replayedWith(true)

    expect(withUsage.records.lines('01').some((line) => line.kind === 'result' && line.usage !== undefined)).toBe(true)
    expect(without.records.lines('01').some((line) => line.kind === 'result' && line.usage !== undefined)).toBe(false)
    expect(withUsage.calls).toEqual([])
    expect(withUsage.divergence).toBeUndefined()
    expect(withUsage.history).toEqual(without.history)
  })

  it('runs again, as a crash, the step that was running when the run stopped', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    const ticket = await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    // The steps before it are replayed: only it and the ones after run.
    expect(calls.map((call) => `${call.ref.actorId.ticket ?? ''}:${call.ref.label}`)).toEqual([
      '01:validate #2',
      '01:code-review #1',
      '01:pull-request #1',
    ])
    expect(records.lines('01')).toContainEqual({
      kind: 'crash',
      step: id.defaultStep('validate'),
      attempt: 1,
      error: 'the run stopped while the step ran',
    })
    expect(ticket.context.history.map((attempt) => attempt.step)).toEqual([
      'implement',
      'validate',
      'validate',
      'code-review',
      'pull-request',
    ])
  })

  it('records the result of the step that was running when the run stopped, which the runner rejoins', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const { runner, calls, rejoined } = fakeRunner({}, { rejoin: { validate: [{}] } })
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()

    expect(rejoined.map((call) => `${call.ref.actorId.ticket ?? ''}:${call.ref.label}`)).toEqual(['01:validate #1'])
    expect(calls.map((call) => `${call.ref.actorId.ticket ?? ''}:${call.ref.label}`)).toEqual([
      '01:code-review #1',
      '01:pull-request #1',
    ])
    expect(records.lines('01').filter((line) => line.kind === 'crash')).toEqual([])
    expect(records.lines('01')).toContainEqual({
      kind: 'result',
      step: id.defaultStep('validate'),
      attempt: 1,
      outcome: anOutcome(),
    })
  })

  it('checks the writes of a rejoined step against the checkpoint taken when it started', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      scopes: { validate: { write: ['src/**'] } },
    })
    const records = fakeRecords()
    const stopped = fakeRunner({ ...oneTicket, validate: ['hang'] })
    const run = await startRecorded(pipeline, {
      runner: { ...stopped.runner, workingCopy: fakeWorkingCopy({}).workingCopy },
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const { runner } = fakeRunner({}, { rejoin: {} })
    const { workingCopy, restored, checkpoints } = fakeWorkingCopy({ validate: [['docs/notes.md']] })
    resumed({ ...runner, workingCopy }, { records })
    await until(() => restored.length > 0)

    expect(checkpoints[0]).toBe('validate (rejoined)')
    expect(restored).toEqual([['docs/notes.md']])
  })

  it('takes no checkpoint for a parallel step its record replays', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      scopes: { validate: { write: ['reports/**'] }, review: { write: ['notes/**'] } },
      delivery: {
        graphs: {
          default: {
            start: 'implement',
            steps: {
              implement: { prompt: 'implement', onPass: 'checks' },
              checks: { parallel: ['validate', 'review'], onPass: 'report' },
              validate: { prompt: 'validate' },
              review: { prompt: 'review' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const first = fakeWorkingCopy({})
    const run = await startRecorded(pipeline, {
      runner: { ...fakeRunner({ ...oneTicket, report: ['hang'] }).runner, workingCopy: first.workingCopy },
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'report.running' })
    run.machine.stop()
    expect(first.checkpoints).toContain('checks')

    const { workingCopy, checkpoints } = fakeWorkingCopy({})
    await replayed(resumed({ ...fakeRunner({ report: ['hang'] }).runner, workingCopy }, { records }))

    expect(checkpoints).toEqual([])
  })

  it('runs again, as a crash, the step that was running when the run stopped and that the runner cannot find', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const { runner, calls } = fakeRunner({}, { rejoin: { validate: ['missing'] } })
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })

    expect(records.lines('01')).toContainEqual({
      kind: 'crash',
      step: id.defaultStep('validate'),
      attempt: 1,
      error: 'the run stopped while the step ran',
    })
    expect(calls.map((call) => `${call.ref.actorId.ticket ?? ''}:${call.ref.label}`)).toEqual([
      '01:validate #2',
      '01:code-review #1',
      '01:pull-request #1',
    ])
  })

  it('records the crash of a rejoined step whose session ended without an outcome, and runs it again', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const { runner, calls } = fakeRunner({}, { rejoin: { validate: [new Error('no outcome (exit 1)')] } })
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })

    expect(records.lines('01')).toContainEqual({
      kind: 'crash',
      step: id.defaultStep('validate'),
      attempt: 1,
      error: 'no outcome (exit 1)',
    })
    expect(calls.map((call) => `${call.ref.actorId.ticket ?? ''}:${call.ref.label}`)).toEqual([
      '01:validate #2',
      '01:code-review #1',
      '01:pull-request #1',
    ])
  })

  it('replays the events of a step a human ran, and records its decisions once', async () => {
    const pipeline = aPipeline({ upstream: AUTO_APPROVED_PLAN })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(oneTicket).runner, records })
    await at(run.machine, 'plan.with-human')
    await run.send({ type: 'step.completed', outcome: anOutcome() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()
    run.machine.stop()
    const before = records.lines('feature')

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()
    expect(calls).toEqual([])
    expect(records.lines('feature')).toEqual(before)
  })

  it('keeps the slug the feature started with over the one its first step returns', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const { runner, calls } = fakeRunner({ ...oneTicket, plan: [{ slug: 'new' }], implement: ['hang'] })
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'default',
      pipeline,
      slug: 'old',
      runner,
      append: records.append,
    })
    run.machine.start()
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    run.machine.stop()
    expect(records.lines('feature')[0]).toEqual({
      kind: 'start',
      name: 'default',
      pipeline: recordedPipeline(pipeline),
      slug: 'old',
    })
    expect(calls.find((call) => call.ref.actorId.ticket === '01')?.baseBranch).toBe('feat/invoices-old')

    const again = fakeRunner()
    const resumedRun = resumed(again.runner, { records })
    await waitFor(resumedRun.machine, (s) => s.status === 'done', { timeout: 2000 })
    expect(
      again.calls
        .filter((call) => call.ref.actorId.ticket !== undefined && call.ref.step !== 'report')
        .map((call) => [call.ref.actorId.ticket, call.baseBranch]),
    ).toEqual([['01', 'feat/invoices-old']])
  })

  it('runs a ticket that starts after the resume as a fresh one', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...TWO_TICKETS, implement: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    run.machine.stop()

    const again = resumed(fakeRunner().runner, { records })
    await waitFor(again.machine, (s) => s.status === 'done', { timeout: 2000 })
    await settle()
    expect(records.lines('01').map((line) => line.kind)).toEqual(['crash', 'result', 'result'])
    expect(records.lines('02').map((line) => line.kind)).toEqual(['result', 'result'])
  })

  it('replays a crash and the rerun that is its next attempt without a divergence', async () => {
    const { records } = await recordedCrashAndRerun()

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()

    expect(again.divergence()).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('does not tell again a crash a record replays', async () => {
    const { records } = await recordedCrashAndRerun()

    const crashed: string[] = []
    const again = resumed(fakeRunner().runner, { records, onCrash: (_, error) => crashed.push(error.message) })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()

    expect(crashed).toEqual([])
  })

  it('counts the interrupted run against the step’s crashes', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan'), maxCrashes: 1 })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, implement: [new Error('the session died'), 'hang'] }).runner,
      records,
    })
    await until(() => records.lines('01').length === 1)
    await settle()
    run.machine.stop()

    const { runner, calls } = fakeRunner()
    const again = resumed(runner, { records })
    const ticket = await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'implement.failed' })
    expect(calls).toEqual([])
    expect(ticket.context.steps[id.defaultStep('implement')]?.error).toContain('the run stopped while the step ran')
  })

  it('stops on a record that does not match the pipeline', async () => {
    const pipeline = aPipeline({ upstream: REVIEWED_UPSTREAM })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner().runner, records })
    await at(run.machine, 'spec-review')
    run.machine.stop()

    const tampered = records.records()
    tampered.feature = tampered.feature.map((line) =>
      line.kind === 'result' ? { ...line, step: StepId.parse('other') } : line,
    )
    const again = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: tampered,
      runner: fakeRunner().runner,
      append: records.append,
    })
    again.machine.start()
    await until(() => again.machine.getSnapshot().status === 'stopped')
    expect(again.machine.getSnapshot().status).toBe('stopped')
    expect(again.divergence()?.message).toContain('holds the result of other #1 where the machine runs research #1')
  })

  it('names the line to remove when a step is recorded again after its result', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records,
    })
    await at(run.machine, 'spec-review')
    run.machine.stop()

    const recorded = records.records()
    const [start, result, ...rest] = recorded.feature
    if (start === undefined || result?.kind !== 'result') {
      throw new Error('the record holds no result after its start')
    }
    recorded.feature = [
      start,
      result,
      { kind: 'crash', step: result.step, attempt: result.attempt, error: 'the run stopped while the step ran' },
      ...rest,
    ]
    const again = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: fakeRunner().runner,
      append: records.append,
    })
    again.machine.start()
    await until(() => again.machine.getSnapshot().status === 'stopped')

    const divergence = again.divergence()
    expect(divergence).toBeInstanceOf(RecordDivergence)
    expect(divergence).toMatchObject({ record: 'feature', line: 2, remove: true })
    expect(divergence?.message).toContain(
      'its line 3 holds the crash of research #1 where the machine runs spec #1, and its line 2 already holds the result of research #1',
    )
  })

  it('refuses a human event while its record is still replayed', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records,
    })
    await at(run.machine, 'spec-review')
    run.machine.stop()
    const again = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      runner: fakeRunner().runner,
      append: records.append,
    })
    await expect(again.send({ type: 'pr.merged' })).rejects.toThrow('still being replayed')
  })

  it('refuses a record that does not start with its pipeline', () => {
    expect(() =>
      resumeFeature({
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        records: { feature: [], tickets: {} },
        runner: fakeRunner().runner,
        append: async () => {},
      }),
    ).toThrow('does not start with its pipeline')
  })
})

describe('observing a feature', () => {
  it('shows the step a record leaves open as running, without running or recording anything', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...TWO_TICKETS, validate: ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()
    const before = records.records()

    const view = await observeFeature({ feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, records: before })
    expect(view).toEqual({
      feature: 'invoices',
      upstream: { state: 'done' },
      delivering: true,
      tickets: [
        { ticket: id.FIRST_TICKET, state: 'running', step: id.defaultStep('validate'), attempt: 1, crashes: 0 },
        { ticket: id.SECOND_TICKET, state: 'not started', after: ['01'] },
      ],
    })
    expect(records.records()).toEqual(before)
  })

  it('reads a ticket’s state from a record written on configured branch names', async () => {
    const naming = branchNamingOf({ feature: 'feat/{feature}-{slug}', ticket: 'feat/{feature}.{ticket}' })
    const pipeline = aPipeline({ upstream: aLinearUpstream('migration-plan') })
    const records = fakeRecords()
    const { runner, calls } = fakeRunner({ ...TWO_TICKETS, validate: ['hang'] })
    const run = await startFeature({
      feature: id.FEATURE,
      name: 'bugfix',
      pipeline,
      runner,
      naming,
      append: records.append,
    })
    run.machine.start()
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()
    expect(
      new Set(calls.filter((call) => call.ref.actorId.ticket === id.FIRST_TICKET).map((call) => call.branch)),
    ).toEqual(new Set(['feat/invoices.01']))

    const view = await observeFeature({ feature: id.FEATURE, naming, records: records.records() })
    expect(view.tickets).toEqual([
      { ticket: id.FIRST_TICKET, state: 'running', step: id.defaultStep('validate'), attempt: 1, crashes: 0 },
      { ticket: id.SECOND_TICKET, state: 'not started', after: ['01'] },
    ])
  })

  it('replays past a ticket that merged itself, to the ticket that depends on it', async () => {
    const merging = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          default: {
            steps: {
              implement: { prompt: 'implement', onPass: 'validate' },
              validate: { prompt: 'validate', onPass: 'merge' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const run = await startRecorded(merging, {
      runner: fakeRunner({ ...TWO_TICKETS, [`${id.SECOND_TICKET}:validate`]: ['hang'] }).runner,
      records,
    })
    await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    await run.land(id.FIRST_TICKET)
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'validate.running' })
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.tickets).toEqual([
      { ticket: id.FIRST_TICKET, state: 'done' },
      { ticket: id.SECOND_TICKET, state: 'running', step: id.defaultStep('validate'), attempt: 1, crashes: 0 },
    ])
  })

  it('observes a feature whose pipeline declares write scopes', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records,
    })
    await at(run.machine, 'spec-review')
    run.machine.stop()

    const [start, ...rest] = records.records().feature
    if (start?.kind !== 'start') {
      throw new Error('the record does not start with its pipeline')
    }
    const scoped = { ...start, pipeline: { ...start.pipeline, scopes: { implement: { write: ['src/**'] } } } }
    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: { ...records.records(), feature: [scoped, ...rest] },
    })
    expect(view.upstream).toEqual({
      state: 'waiting',
      step: id.defaultStep('spec-review'),
      on: 'human',
      accepts: ['gate.approved', 'gate.changesRequested', 'pr.merged'],
    })
  })

  it('shows a feature waiting on a human at its own gate', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
      runner: fakeRunner().runner,
      records,
    })
    await at(run.machine, 'spec-review')
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.upstream).toEqual({
      state: 'waiting',
      step: id.defaultStep('spec-review'),
      on: 'human',
      accepts: ['gate.approved', 'gate.changesRequested', 'pr.merged'],
    })
    expect(view.tickets).toEqual([])
  })

  it('shows a ticket waiting on its review gate, and one that waits for a retry', async () => {
    const pipeline = aPipeline({ upstream: aLinearUpstream('plan'), maxCrashes: 1 })
    const records = fakeRecords()
    const parallel = {
      tickets: [
        {
          tickets: [
            { id: id.FIRST_TICKET, dependsOn: [] },
            { id: id.SECOND_TICKET, dependsOn: [] },
          ],
        },
      ],
    }
    const crashing = { '02:implement': [new Error('the session died'), new Error('the session died')] }
    const run = await startRecorded(pipeline, { runner: fakeRunner({ ...parallel, ...crashing }).runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'implement.failed' })
    await settle()
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: id.defaultStep('human-review'),
        on: 'human',
        accepts: ['gate.approved', 'pr.merged'],
      },
      {
        ticket: id.SECOND_TICKET,
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'retry',
        error: 'Error: the session died',
        graph: 'ticket',
        retrySteps: ['implement', 'validate', 'code-review', 'apply-review', 'pull-request', 'report'],
      },
    ])
  })

  it('shows a ticket out of failures as waiting for a retry', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            maxFailures: 1,
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const failing = {
      '01:implement': [
        { result: 'failed' as const, error: 'tests red' },
        { result: 'failed' as const, error: 'tests red' },
      ],
    }
    const run = await startRecorded(pipeline, { runner: fakeRunner({ ...oneTicket, ...failing }).runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await settle()
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'retry',
        error: 'tests red',
        graph: 'ticket',
        retrySteps: ['implement', 'report'],
      },
    ])
  })

  describe('a step a retry started, left without a result', () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            maxFailures: 1,
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const failing = {
      '01:implement': [
        { result: 'failed' as const, error: 'tests red' },
        { result: 'failed' as const, error: 'tests red' },
        'hang' as const,
        'hang' as const,
      ],
    }

    async function retriedThenStopped() {
      const records = fakeRecords()
      const script = fakeRunner({ ...oneTicket, ...failing })
      const run = await startRecorded(pipeline, { runner: script.runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await settle()
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
      run.machine.stop()
      return { records, script }
    }

    it('shows as started on the retry', async () => {
      const { records } = await retriedThenStopped()

      const view = await observeFeature({
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })
      expect(view.tickets).toEqual([
        {
          ticket: id.FIRST_TICKET,
          state: 'running',
          step: id.defaultStep('implement'),
          attempt: 3,
          crashes: 0,
          startedOn: 'retry',
        },
      ])
    })

    it('shows as running once a resume recorded its crash', async () => {
      const { records, script } = await retriedThenStopped()
      const again = resumed(script.runner, { records })
      await until(() => records.lines(id.FIRST_TICKET).at(-1)?.kind === 'crash')
      again.machine.stop()

      const view = await observeFeature({
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })
      expect(view.tickets).toEqual([
        { ticket: id.FIRST_TICKET, state: 'running', step: id.defaultStep('implement'), attempt: 4, crashes: 1 },
      ])
    })
  })

  it('shows a ticket waiting on its decisions, with their choices', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const decision = aDecision({ options: ['USD'] })
    const records = fakeRecords()
    const asking = { '01:implement': [{ decisions: [decision] }] }
    const run = await startRecorded(pipeline, { runner: fakeRunner({ ...oneTicket, ...asking }).runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.awaitingAnswers' })
    await settle()
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: id.defaultStep('implement'),
        on: 'answers',
        decisions: [decision],
      },
    ])
  })

  describe('a ticket that merges itself', () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          storage: {
            description: 'storage tickets',
            steps: {
              implement: { prompt: 'implement', onPass: 'merge' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          api: {
            description: 'api tickets',
            steps: {
              implement: { prompt: 'implement', onPass: 'human-review' },
              'human-review': { gate: true, onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const stacked = {
      tickets: [
        {
          tickets: [
            { id: id.FIRST_TICKET, dependsOn: [], graph: 'storage' },
            { id: id.SECOND_TICKET, dependsOn: [id.FIRST_TICKET], graph: 'api' },
          ],
        },
      ],
    }

    it('replays its landing from the feature’s record, so its dependent replays to the end', async () => {
      const records = fakeRecords()
      const run = await startRecorded(pipeline, { runner: fakeRunner(stacked).runner, records })
      await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
      await run.land(id.FIRST_TICKET)
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      await settle()
      run.machine.stop()

      expect(records.lines('feature').at(-1)).toMatchObject({ kind: 'landed', ticket: id.FIRST_TICKET })
      const view = await observeFeature({
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })
      expect(view.tickets).toEqual([
        { ticket: id.FIRST_TICKET, state: 'done' },
        {
          ticket: id.SECOND_TICKET,
          state: 'waiting',
          step: id.defaultStep('human-review'),
          on: 'human',
          accepts: ['gate.approved', 'pr.merged'],
        },
      ])
    })

    it('records a landing once, though a resumed run lands the ticket again', async () => {
      const records = fakeRecords()
      const run = await startRecorded(pipeline, { runner: fakeRunner(stacked).runner, records })
      await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
      await run.land(id.FIRST_TICKET)
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      await settle()
      run.machine.stop()

      const again = resumed(fakeRunner().runner, { records })
      await ticketAt(again.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      await again.land(id.FIRST_TICKET)
      again.machine.stop()

      expect(records.lines('feature').filter((line) => line.kind === 'landed')).toHaveLength(1)
      expect(again.machine.getSnapshot().context.landed).toEqual([id.FIRST_TICKET])
    })
  })

  it('shows the tickets that are done', async () => {
    const pipeline = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(TWO_TICKETS).runner, records })
    await waitFor(run.machine, (s) => s.status === 'done', { timeout: 2000 })
    await settle()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.tickets).toEqual([
      { ticket: id.FIRST_TICKET, state: 'done' },
      { ticket: id.SECOND_TICKET, state: 'done' },
    ])
  })
})

describe('what an actor’s snapshot waits on', () => {
  it('reads the wait of a ticket at its gate, and none for the feature delivering it', async () => {
    const waits = new Map<string, WaitingView | undefined>()
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: aLinearUpstream('plan') }),
      runner: fakeRunner(oneTicket).runner,
      append: fakeRecords().append,
      inspect: (event) => {
        const snapshot = pipelineSnapshot(event)
        if (snapshot !== undefined) {
          waits.set(snapshot.context.actorId.machineId, waitingOf(snapshot))
        }
      },
    })
    run.machine.start()
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await settle()
    run.machine.stop()

    expect(waits.get(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET).machineId)).toEqual({
      state: 'waiting',
      step: id.defaultStep('human-review'),
      on: 'human',
      accepts: ['gate.approved', 'pr.merged'],
    })
    expect(waits.get('feature')).toBeUndefined()
  })

  it('reads the wait of the feature at its own gate', async () => {
    const waits = new Map<string, WaitingView | undefined>()
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: REVIEWED_UPSTREAM }),
      runner: fakeRunner().runner,
      append: fakeRecords().append,
      inspect: (event) => {
        const snapshot = pipelineSnapshot(event)
        if (snapshot !== undefined) {
          waits.set(snapshot.context.actorId.machineId, waitingOf(snapshot))
        }
      },
    })
    run.machine.start()
    await at(run.machine, 'spec-review')
    run.machine.stop()

    expect(waits.get('feature')).toEqual({
      state: 'waiting',
      step: id.defaultStep('spec-review'),
      on: 'human',
      accepts: ['gate.approved', 'gate.changesRequested', 'pr.merged'],
    })
  })
})

describe('a feature started from a tracker issue', () => {
  const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
  const keyed = {
    tickets: [
      {
        tickets: [
          { id: id.FIRST_TICKET, dependsOn: [], trackerKey: 'DATA-14' },
          { id: id.SECOND_TICKET, dependsOn: [] },
        ],
      },
    ],
  }
  const begin = async (runner: StepRunner, records: ReturnType<typeof fakeRecords>) => {
    const run = await startFeature({
      name: 'default',
      feature: FeatureName.parse('data-12'),
      naming: DEFAULT_BRANCH_NAMING,
      pipeline,
      trackerKey: 'DATA-12',
      input: '# Export invoices\n\nAs CSV.',
      runner,
      append: records.append,
    })
    run.machine.start()
    return run
  }

  it('keeps the issue’s key and the feature input in the start line of its record', async () => {
    const records = fakeRecords()
    const run = await begin(fakeRunner({ plan: ['hang'] }).runner, records)
    expect(records.lines('feature')[0]).toEqual({
      kind: 'start',
      name: 'default',
      pipeline: recordedPipeline(pipeline),
      trackerKey: 'DATA-12',
      input: '# Export invoices\n\nAs CSV.',
    })
    run.machine.stop()
  })

  it('gives its own steps the input and its key, and each ticket its own key and no input', async () => {
    const { runner, calls } = fakeRunner(keyed)
    const run = await begin(runner, fakeRecords())
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    const of = (ticket: TicketId | undefined, step: string) =>
      calls.find((call) => call.ref.actorId.ticket === ticket && call.ref.step === step)
    expect(of(undefined, 'plan')).toMatchObject({
      trackerKey: 'DATA-12',
      input: '# Export invoices\n\nAs CSV.',
    })
    expect(of(undefined, 'tickets')).toMatchObject({ trackerKey: 'DATA-12' })
    expect(of(id.FIRST_TICKET, 'pull-request')).toMatchObject({ trackerKey: 'DATA-14' })
    expect(of(id.FIRST_TICKET, 'implement')).not.toHaveProperty('input')
    expect(of(id.SECOND_TICKET, 'pull-request')).not.toHaveProperty('trackerKey')
    run.machine.stop()
  })

  it('keeps its input and its key on resume', async () => {
    const records = fakeRecords()
    const run = await begin(fakeRunner({ plan: ['hang'] }).runner, records)
    await at(run.machine, 'plan.running')
    run.machine.stop()

    const { runner, calls } = fakeRunner({ tickets: ['hang'] })
    const again = resumeFeature({
      feature: FeatureName.parse('data-12'),
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      runner,
      append: records.append,
    })
    again.machine.start()
    await at(again.machine, 'tickets.running')
    expect(calls.map((call) => [call.ref.step, call.trackerKey, call.input])).toEqual([
      ['plan', 'DATA-12', '# Export invoices\n\nAs CSV.'],
      ['tickets', 'DATA-12', '# Export invoices\n\nAs CSV.'],
    ])
    again.machine.stop()
  })
})

describe('replaying a write scope check', () => {
  const pipeline = aPipeline({
    upstream: aLinearUpstream('plan'),
    scopes: { implement: { write: ['src/**'] } },
  })
  const hanging = (throws: number) => {
    let left = throws
    const workingCopy: WorkingCopy = {
      ...fakeWorkingCopy({}).workingCopy,
      changedSince: async () => {
        if (left > 0) {
          left -= 1
          throw new Error('git failed')
        }
        return new Promise<never>(() => {})
      },
    }
    return workingCopy
  }

  it('replays a check that blocked the step, and the retry that followed, into a check that runs once', async () => {
    const records = fakeRecords()
    const first = fakeRunner(oneTicket)
    const run = await startRecorded(pipeline, { runner: { ...first.runner, workingCopy: hanging(3) }, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await until(() => records.lines(id.FIRST_TICKET).some((line) => line.kind === 'event'))
    await settle()
    run.machine.stop()
    expect(records.lines(id.FIRST_TICKET).map((line) => line.kind)).toEqual(['result', 'scope', 'event'])

    const again = fakeRunner(oneTicket)
    const { calls, workingCopy } = counting()
    const resumedRun = resumed({ ...again.runner, workingCopy }, { records })

    await ticketAt(resumedRun.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(again.attempts(id.FIRST_TICKET, 'implement')).toEqual([])
    expect(calls.git).toBe(1)
  })

  it('runs the check of a step the stopped run left checking, and records no crash', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: { ...fakeRunner(oneTicket).runner, workingCopy: hanging(0) },
      records,
    })
    await until(() => records.lines(id.FIRST_TICKET).some((line) => line.kind === 'result'))
    await settle()
    run.machine.stop()

    const again = fakeRunner(oneTicket)
    const resumedRun = resumed(
      { ...again.runner, workingCopy: fakeWorkingCopy({ implement: [['src/a.ts']] }).workingCopy },
      { records },
    )

    await ticketAt(resumedRun.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(again.attempts(id.FIRST_TICKET, 'implement')).toEqual([])
    expect(records.lines(id.FIRST_TICKET).map((line) => line.kind)).not.toContain('crash')
    expect(records.lines(id.FIRST_TICKET)).toContainEqual(
      expect.objectContaining({
        kind: 'scope',
        step: 'implement',
        attempt: 1,
        outcome: expect.objectContaining({ result: 'passed' }),
      }),
    )
  })

  it('restarts a step whose pending result resumes in a working copy that lost its checkpoint', async () => {
    const { recorded, records } = await pendingRecord()
    const again = fakeRunner(oneTicket)
    const run = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: { ...again.runner, workingCopy: fakeWorkingCopy({}, { holdsCheckpoint: false }).workingCopy },
      append: records.append,
    })
    run.machine.start()

    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(again.attempts(id.FIRST_TICKET, 'implement')).toEqual([2])
    expect(records.lines(id.FIRST_TICKET)).toContainEqual(
      expect.objectContaining({ kind: 'scope', step: 'implement', attempt: 1, restart: true }),
    )
    run.machine.stop()
  })

  async function pendingRecord() {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: { ...fakeRunner(oneTicket).runner, workingCopy: hanging(0) },
      records,
    })
    await until(() => records.lines(id.FIRST_TICKET).some((line) => line.kind === 'result'))
    await settle()
    run.machine.stop()
    const recorded = records.records()
    const pending = recorded.tickets[id.FIRST_TICKET]?.[0]
    if (pending?.kind !== 'result') {
      throw new Error('the record holds no result of the ticket')
    }
    return { records, recorded, pending }
  }

  const counting = () => {
    const calls = { git: 0 }
    const workingCopy: WorkingCopy = {
      ...fakeWorkingCopy({}).workingCopy,
      changedSince: async () => {
        calls.git += 1
        return []
      },
    }
    return { calls, workingCopy }
  }

  it.each([
    ['a scope line that restarts', true],
    ['a result of a newer attempt', false],
  ])('replays %s as a restart of the step, without a git call', async (_title, scoped) => {
    const { records, recorded, pending } = await pendingRecord()
    const { scopeCheck: _scopeCheck, ...final } = pending
    const restart: RecordLine[] = scoped
      ? [{ kind: 'scope', step: pending.step, attempt: pending.attempt, restart: true }]
      : []
    recorded.tickets[id.FIRST_TICKET] = [pending, ...restart, { ...final, attempt: 2 }]
    const again = fakeRunner(oneTicket)
    const { calls, workingCopy } = counting()
    const run = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: { ...again.runner, workingCopy },
      append: records.append,
    })
    run.machine.start()

    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(again.attempts(id.FIRST_TICKET, 'implement')).toEqual([])
    expect(calls.git).toBe(0)
    run.machine.stop()
  })

  it('reports a record whose line after a pending result is not that of the check', async () => {
    const { records, recorded, pending } = await pendingRecord()
    recorded.tickets[id.FIRST_TICKET] = [
      pending,
      { kind: 'crash', step: pending.step, attempt: pending.attempt, error: 'the session died' },
    ]
    const { calls, workingCopy } = counting()
    const run = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: { ...fakeRunner(oneTicket).runner, workingCopy },
      append: records.append,
    })
    run.machine.start()
    await until(() => run.divergence() !== undefined)

    expect(run.divergence()).toBeInstanceOf(RecordDivergence)
    expect(run.divergence()?.message).toContain(
      'its line 2 holds the crash of implement #1 where the machine checks the write scope of implement #1',
    )
    expect(calls.git).toBe(0)
    run.machine.stop()
  })

  it('leaves the check of a step waiting while the next line of its record is a block', async () => {
    const { records, recorded, pending } = await pendingRecord()
    recorded.tickets[id.FIRST_TICKET] = [
      pending,
      { kind: 'event', event: { type: 'block', reason: 'the ticket is parked' } },
    ]
    const { calls, workingCopy } = counting()
    const run = resumeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: recorded,
      runner: { ...fakeRunner(oneTicket).runner, workingCopy },
      append: records.append,
    })
    run.machine.start()

    const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(run.divergence()).toBeUndefined()
    expect(parked.context.blocked).toEqual({ step: 'implement', reason: 'the ticket is parked' })
    expect(calls.git).toBe(0)
    expect(records.lines(id.FIRST_TICKET)).toHaveLength(1)
    run.machine.stop()
  })

  it('shows a step whose check is pending as running, and checks nothing', async () => {
    const { recorded } = await pendingRecord()
    const view = await observeFeature({ feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, records: recorded })
    expect(view.tickets).toEqual([
      { ticket: id.FIRST_TICKET, state: 'running', step: id.defaultStep('implement'), attempt: 1, crashes: 0 },
    ])
  })
})
