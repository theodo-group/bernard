import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { fakeRecords, fakeRunner, fakeWorkingCopy, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aDecision, anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import type { StepRunner } from '#orchestrator/ports.ts'
import { observeFeature } from '#orchestrator/record/observe.ts'
import { isAt } from '#orchestrator/status/status.ts'
import type { StepRun } from '#orchestrator/step/step.ts'
import { at, oneTicket, resumed, settle, startRecorded, ticketAt, tickets, until } from './helpers.ts'

const observed = (records: ReturnType<typeof fakeRecords>) =>
  observeFeature({ feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, records: records.records() })
const eventLines = (records: ReturnType<typeof fakeRecords>, record: string) =>
  records.lines(record).filter((line) => line.kind === 'event')

const RETRY_STEPS = ['implement', 'validate', 'code-review', 'apply-review', 'pull-request', 'report']

const block = (reason = 'wait for the API') => ({ type: 'block' as const, reason })
const auto = aLinearUpstream('plan')
const ticketBlock = (ticket: TicketId, reason = 'wait for the API') => ({
  type: 'ticket' as const,
  ticket,
  event: block(reason),
})

describe('blocking a ticket', () => {
  const states: {
    name: string
    script: Record<string, Scripted[]>
    extra: Partial<Pipeline>
    path: string
    step: string
    expected: number[]
  }[] = [
    {
      name: 'running',
      script: { '01:validate': ['hang'] },
      extra: {},
      path: 'validate.running',
      step: 'validate',
      expected: [1, 2],
    },
    {
      name: 'awaitingAnswers',
      script: { '01:validate': [{ decisions: [aDecision()] }] },
      extra: {},
      path: 'validate.awaitingAnswers',
      step: 'validate',
      expected: [1, 2],
    },
    {
      name: 'failed',
      script: { '01:validate': [new Error('died')] },
      extra: { maxCrashes: 0 },
      path: 'validate.failed',
      step: 'validate',
      expected: [1, 2],
    },
    {
      name: 'blocked',
      script: { '01:validate': [{ result: 'blocked', error: 'no access' }] },
      extra: {},
      path: 'validate.blocked',
      step: 'validate',
      expected: [1, 2],
    },
    { name: 'a gate', script: {}, extra: {}, path: 'human-review', step: 'human-review', expected: [] },
  ]

  it.each(states)(
    'parks a ticket that is $name, and a retry runs its step again',
    async ({ script, extra, path, step, expected }) => {
      const pipeline = aPipeline({ upstream: auto, ...extra })
      const records = fakeRecords()
      const { runner, attempts } = fakeRunner({ ...oneTicket, ...script })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path })

      await run.send(ticketBlock(id.FIRST_TICKET))
      const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      expect(parked.context.blocked).toEqual({ step, reason: 'wait for the API' })
      expect(parked.context.failureCounts).toEqual({})
      expect(records.lines(id.FIRST_TICKET)).toContainEqual({ kind: 'event', event: { ...block(), step } })

      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await settle()
      expect(records.lines(id.FIRST_TICKET)).toContainEqual({ kind: 'event', event: { type: 'retry', step } })
      const again = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(again.context.blocked).toBeUndefined()
      expect(again.context.failureCounts).toEqual({})
      expect(attempts(id.FIRST_TICKET, step)).toEqual(expected)
    },
  )

  it('counts a blocked running step as an attempt, so that the retry is the next one', async () => {
    const pipeline = aPipeline({ upstream: auto })
    const records = fakeRecords()
    const { runner, attempts } = fakeRunner({ ...oneTicket, '01:validate': ['hang'] })
    const run = await startRecorded(pipeline, { runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(parked.context.history.filter((attempt) => attempt.step === 'validate')).toEqual([
      { step: 'validate', ticket: id.FIRST_TICKET, attempt: 1, result: 'blocked' },
    ])
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(attempts(id.FIRST_TICKET, 'validate')).toEqual([1, 2])
  })

  it('hands the failures of the parked step back with the retry', async () => {
    const records = fakeRecords()
    const { runner, attempts } = fakeRunner({ ...oneTicket, '01:validate': [{ result: 'failed' }, 'hang', 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await until(() => attempts(id.FIRST_TICKET, 'validate').length === 2)
    await run.send(ticketBlock(id.FIRST_TICKET))
    const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(parked.context.failureCounts).toEqual({ validate: 1 })
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    const again = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    expect(again.context.failureCounts).toEqual({})
  })

  it('refuses a block while the result of the running step is being recorded', async () => {
    let commit: (() => void) | undefined
    const records = fakeRecords(async (actorId, line) => {
      if (actorId.ticket === id.FIRST_TICKET && line.kind === 'result' && line.step === 'validate') {
        await new Promise<void>((resolve) => {
          commit = resolve
        })
      }
    })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner: fakeRunner(oneTicket).runner, records })
    await until(() => commit !== undefined)
    await expect(run.send(ticketBlock(id.FIRST_TICKET))).rejects.toThrow('takes no block now')
    commit?.()
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
  })

  it('refuses a second block and keeps the first reason', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner: fakeRunner(oneTicket).runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await run.send(ticketBlock(id.FIRST_TICKET, 'first'))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await expect(run.send(ticketBlock(id.FIRST_TICKET, 'second'))).rejects.toThrow('takes no block now')
    const parked = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(parked.context.blocked?.reason).toBe('first')
    expect(eventLines(records, id.FIRST_TICKET)).toHaveLength(1)
  })

  it('discards the result of a session that ends after the block, and aborts its signal', async () => {
    const records = fakeRecords()
    const late: { resolve?: (run: StepRun) => void } = {}
    const signals: AbortSignal[] = []
    const runner: StepRunner = {
      run: (request, options) => {
        if (request.ref.step === 'validate' && request.ref.attempt === 1) {
          signals.push(options?.signal ?? new AbortController().signal)
          return new Promise((resolve) => {
            late.resolve = resolve
          })
        }
        return Promise.resolve({
          outcome: {
            result: 'passed',
            decisions: [],
            ...(request.ref.step === 'tickets' && { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }),
          },
        })
      },
    }
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(signals[0]?.aborted).toBe(true)
    late.resolve?.({ outcome: { result: 'passed', decisions: [] } })
    await settle()
    await run.settled()
    expect(records.lines(id.FIRST_TICKET).filter((line) => line.kind === 'result' || line.kind === 'crash')).toEqual([
      expect.objectContaining({ kind: 'result', step: 'implement' }),
    ])
  })

  it('discards the error of a session that ends after the block', async () => {
    const records = fakeRecords()
    let reject: ((error: Error) => void) | undefined
    const runner: StepRunner = {
      run: (request) => {
        if (request.ref.step === 'validate') {
          return new Promise((_, no) => {
            reject = no
          })
        }
        return Promise.resolve({
          outcome: {
            result: 'passed',
            decisions: [],
            ...(request.ref.step === 'tickets' && { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }),
          },
        })
      },
    }
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    reject?.(new Error('killed'))
    await settle()
    await run.settled()
    expect(records.lines(id.FIRST_TICKET).some((line) => line.kind === 'crash')).toBe(false)
  })
})

describe('blocking a feature', () => {
  const interactive = {
    start: 'plan',
    steps: {
      plan: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'tickets' },
      tickets: { prompt: 'tickets', onPass: 'DELIVER' },
    },
  }
  const states: {
    name: string
    extra: Partial<Pipeline> | Record<string, unknown>
    path: string
    step: string
    script?: Record<string, Scripted[]>
  }[] = [
    {
      name: 'an auto upstream step that runs',
      extra: { upstream: auto },
      path: 'plan.running',
      step: 'plan',
    },
    {
      name: 'an upstream step that awaits answers',
      extra: { upstream: auto },
      path: 'plan.awaitingAnswers',
      step: 'plan',
      script: { plan: [{ decisions: [aDecision()] }] },
    },
    {
      name: 'an upstream step that failed',
      extra: { upstream: auto, maxCrashes: 0 },
      path: 'plan.failed',
      step: 'plan',
      script: { plan: [new Error('died')] },
    },
    {
      name: 'an upstream step that ended blocked',
      extra: { upstream: auto },
      path: 'plan.blocked',
      step: 'plan',
      script: { plan: [{ result: 'blocked', error: 'no access' }] },
    },
    { name: 'a gate step', extra: { upstream: REVIEWED_UPSTREAM }, path: 'spec-review', step: 'spec-review' },
    {
      name: 'an interactive step',
      extra: { upstream: interactive },
      path: 'plan.with-human',
      step: 'plan',
    },
  ]

  const expectedAttempts: Record<string, number[]> = {
    'plan.running': [1, 2],
    'plan.awaitingAnswers': [1, 2],
    'plan.failed': [1, 2],
    'plan.blocked': [1, 2],
    'spec-review': [],
    'plan.with-human': [],
  }

  const revivedAt: Record<string, string> = {
    'spec-review': 'spec-review',
    'plan.with-human': 'plan.with-human',
  }

  it.each(states)('parks $name, and a retry starts it from scratch', async ({ extra, path, step, script }) => {
    const pipeline = aPipeline(extra)
    const records = fakeRecords()
    const { runner, calls } = fakeRunner(path.endsWith('running') ? { [step]: ['hang'] } : script)
    const run = await startRecorded(pipeline, { runner, records })
    await at(run.machine, path)

    await run.send(block())
    const parked = await at(run.machine, 'BLOCK')
    expect(parked.context.blocked).toEqual({ step, reason: 'wait for the API' })

    await run.send({ type: 'retry' })
    const again = await waitFor(run.machine, (s) => s.context.blocked === undefined && !isAt(s, 'BLOCK'))
    expect(again.context.blocked).toBeUndefined()
    if (revivedAt[path] !== undefined) {
      await at(run.machine, revivedAt[path])
    }
    await settle()
    const ran = calls.filter((call) => call.ref.step === step).map((call) => call.ref.attempt)
    expect(ran).toEqual(expectedAttempts[path])
  })

  it('counts the failed result of an upstream step once, so that the retry of its block is the next attempt', async () => {
    const upstream = {
      start: 'plan',
      steps: {
        plan: { prompt: 'plan', maxFailures: 0, onPass: 'tickets' },
        tickets: { prompt: 'tickets', onPass: 'DELIVER' },
      },
    }
    const { runner, calls } = fakeRunner({ plan: [{ result: 'failed', error: 'broke' }] })
    const run = await startRecorded(aPipeline({ upstream }), { runner, records: fakeRecords() })
    await at(run.machine, 'BLOCK')
    await run.send({ type: 'retry' })
    await settle()
    expect(calls.filter((call) => call.ref.step === 'plan').map((call) => call.ref.attempt)).toEqual([1, 2])
  })

  it('parks the gate that reviews an interactive step', async () => {
    const upstream = {
      start: 'plan',
      steps: {
        plan: {
          interactive: true,
          prompt: 'Plan the feature.',
          description: 'Plans the feature.',
          onPass: 'plan-review',
        },
        'plan-review': { gate: true, onPass: 'tickets', onChanges: 'plan' },
        tickets: { prompt: 'tickets', onPass: 'DELIVER' },
      },
    }
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream }), { runner: fakeRunner(oneTicket).runner, records })
    await at(run.machine, 'plan.with-human')
    await run.send({ type: 'step.completed', outcome: anOutcome() })
    await at(run.machine, 'plan-review')
    await run.send(block())
    const parked = await at(run.machine, 'BLOCK')
    expect(parked.context.blocked).toEqual({ step: 'plan-review', reason: 'wait for the API' })
    await run.send({ type: 'retry' })
    const again = await at(run.machine, 'plan-review')
    expect(again.context.blocked).toBeUndefined()
  })

  it('parks the tickets step, while it runs', async () => {
    const pipeline = aPipeline({ upstream: auto })
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ tickets: ['hang'] }).runner,
      records: fakeRecords(),
    })
    await at(run.machine, 'tickets.running')
    await run.send(block())
    expect((await at(run.machine, 'BLOCK')).context.blocked?.step).toBe('tickets')
  })

  it('parks a declared tickets step, and a retry runs it again with its prompt', async () => {
    const pipeline = aPipeline({
      upstream: { start: 'tickets', steps: { tickets: { prompt: 'bugfix-tickets', onPass: 'DELIVER' } } },
    })
    const { runner, calls } = fakeRunner({ tickets: ['hang'] })
    const run = await startRecorded(pipeline, { runner, records: fakeRecords() })
    await at(run.machine, 'tickets.running')
    await run.send(block())
    expect((await at(run.machine, 'BLOCK')).context.blocked?.step).toBe('tickets')
    await run.send({ type: 'retry' })
    await settle()
    expect(calls.slice(0, 2).map((call) => [call.ref.step, call.prompt, call.ref.attempt])).toEqual([
      ['tickets', { freeText: true }, 1],
      ['tickets', { freeText: true }, 2],
    ])
  })

  it('refuses a feature block that nothing takes', async () => {
    const run = await startRecorded(aPipeline({ upstream: auto }), {
      runner: fakeRunner(oneTicket).runner,
      records: fakeRecords(),
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await at(run.machine, 'done')
    await expect(run.send(block())).rejects.toThrow('takes no block now')
  })

  describe('during delivery', () => {
    const delivery = tickets(
      [id.FIRST_TICKET, []],
      [id.SECOND_TICKET, []],
      [id.THIRD_TICKET, []],
      [TicketId.parse('04'), [id.FIRST_TICKET]],
    )
    const hanging: Record<string, Scripted[]> = {
      '01:implement': ['hang'],
      '02:implement': ['hang'],
      '03:implement': ['hang'],
    }

    async function parked() {
      const pipeline = aPipeline({ upstream: auto })
      const records = fakeRecords()
      const { runner, attempts } = fakeRunner({ ...delivery, ...hanging })
      const run = await startRecorded(pipeline, { runner, records })
      await ticketAt(run.machine, { ticket: id.THIRD_TICKET, path: 'implement.running' })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'implement.running' })
      await run.send(ticketBlock(id.THIRD_TICKET, 'by hand'))
      await ticketAt(run.machine, { ticket: id.THIRD_TICKET, path: 'BLOCK' })
      await run.send(block('freeze'))
      return { run, records, attempts }
    }

    it('parks the tickets that run, starts no other, and keeps a ticket blocked by hand out of the list', async () => {
      const { run, records, attempts } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'BLOCK' })
      const snapshot = run.machine.getSnapshot()
      expect(snapshot.context.held).toEqual({ reason: 'freeze', tickets: [id.FIRST_TICKET, id.SECOND_TICKET] })
      expect(snapshot.context.started).toEqual([id.FIRST_TICKET, id.SECOND_TICKET, id.THIRD_TICKET])
      await settle()
      expect(attempts(TicketId.parse('04'), 'implement')).toEqual([])
      expect(records.lines('feature')).toContainEqual({
        kind: 'event',
        event: { type: 'block', reason: 'freeze', parked: [id.FIRST_TICKET, id.SECOND_TICKET] },
      })
      expect(records.lines(id.FIRST_TICKET)).toContainEqual({
        kind: 'event',
        event: { type: 'block', reason: 'freeze', byFeature: true, step: 'implement' },
      })
      expect(eventLines(records, id.THIRD_TICKET)).toEqual([
        { kind: 'event', event: { ...block('by hand'), step: 'implement' } },
      ])
    })

    it('refuses a second block while the feature is blocked, and keeps the parked tickets', async () => {
      const { run } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await expect(run.send(block('again'))).rejects.toThrow('takes no block now')
      expect(run.machine.getSnapshot().context.held).toEqual({
        reason: 'freeze',
        tickets: [id.FIRST_TICKET, id.SECOND_TICKET],
      })
    })

    it('revives, with one retry, the tickets the block parked, and no other', async () => {
      const { run, attempts, records } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send({ type: 'retry' })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      expect(run.machine.getSnapshot().context.held).toBeUndefined()
      expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
      expect((await ticketAt(run.machine, { ticket: id.THIRD_TICKET, path: 'BLOCK' })).context.blocked?.reason).toBe(
        'by hand',
      )
      expect(eventLines(records, id.THIRD_TICKET)).toHaveLength(1)
    })

    it('starts no ticket that becomes ready while the feature is blocked', async () => {
      const merging = aPipeline({
        upstream: auto,
        delivery: {
          graphs: {
            default: {
              steps: {
                implement: { prompt: 'implement', onPass: 'merge' },
                merge: { segment: 'merge', exits: { merged: 'DONE' } },
              },
            },
          },
        },
      })
      const { runner, attempts } = fakeRunner(tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, [id.FIRST_TICKET]]))
      const run = await startRecorded(merging, { runner, records: fakeRecords() })
      await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
      await run.send(block('freeze'))
      run.machine.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
      await settle()
      expect(attempts(id.SECOND_TICKET, 'implement')).toEqual([])
      await run.send({ type: 'retry' })
      await until(() => attempts(id.SECOND_TICKET, 'implement').length === 1)
      expect(attempts(id.SECOND_TICKET, 'implement')).toEqual([1])
    })

    it('leaves out of the retry a ticket a human revived in between', async () => {
      const { run, records } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send({ type: 'ticket', ticket: id.SECOND_TICKET, event: { type: 'retry' } })
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      await run.send({ type: 'retry' })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(eventLines(records, id.SECOND_TICKET)).toHaveLength(2)
    })

    it('leaves out of the retry a ticket a human revived and blocked again by hand', async () => {
      const { run, records } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await run.send(ticketBlock(id.FIRST_TICKET, 'by hand again'))
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send({ type: 'retry' })
      await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'human-review' })
      expect((await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })).context.blocked?.reason).toBe(
        'by hand again',
      )
      expect(eventLines(records, id.FIRST_TICKET)).toHaveLength(3)
    })

    it('starts no downstream while the feature is blocked, though its last ticket is retried and delivered', async () => {
      const records = fakeRecords()
      const { runner } = fakeRunner({ ...oneTicket, '01:implement': ['hang'] })
      const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
      await run.send(block('freeze'))
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
      await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })

      expect(isAt(run.machine.getSnapshot(), 'delivering')).toBe(true)

      await run.send({ type: 'retry' })
      await waitFor(run.machine, (s) => !isAt(s, 'delivering'), { timeout: 2000 })
    })

    it('starts the tickets that were about to start once the feature is revived', async () => {
      const { run, attempts } = await parked()
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
      await run.send({ type: 'retry' })
      await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
      await ticketAt(run.machine, { ticket: TicketId.parse('04'), path: 'human-review' })
      expect(attempts(TicketId.parse('04'), 'implement')).toEqual([1])
    })
  })
})

describe('replaying a block', () => {
  function resumedIdle(records: ReturnType<typeof fakeRecords>, script: Record<string, Scripted[]> = {}) {
    const { runner, calls } = fakeRunner(script)
    return { run: resumed(runner, { records }), calls }
  }

  it('replays a block and a retry that follow a step with no result, without a crash line', async () => {
    const pipeline = aPipeline({ upstream: auto })
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...oneTicket, '01:validate': ['hang'] }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.settled()
    run.machine.stop()

    const afterBlock = await observed(records)
    expect(afterBlock.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: 'validate',
        on: 'retry',
        reason: 'wait for the API',
        graph: 'ticket',
        retrySteps: RETRY_STEPS,
      },
    ])

    const { run: again, calls } = resumedIdle(records, { '01:validate': ['hang'] })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await settle()
    expect(again.divergence()).toBeUndefined()
    expect(again.replaying()).toEqual([])
    expect(calls.map((call) => `${call.ref.label}`)).toEqual([])
    expect(records.lines(id.FIRST_TICKET).some((line) => line.kind === 'crash')).toBe(false)

    await again.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })
    await again.settled()
    again.machine.stop()
    const afterRetry = await observed(records)
    expect(afterRetry.tickets).toEqual([
      { ticket: id.FIRST_TICKET, state: 'running', step: 'validate', attempt: 2, crashes: 0, startedOn: 'retry' },
    ])
  })

  it('replays a fanned-out feature block into the feature and into each ticket', async () => {
    const pipeline = aPipeline({ upstream: auto })
    const records = fakeRecords()
    const hang: Record<string, Scripted[]> = { '01:implement': ['hang'], '02:implement': ['hang'] }
    const run = await startRecorded(pipeline, {
      runner: fakeRunner({ ...tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, [id.FIRST_TICKET]]), ...hang }).runner,
      records,
    })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    await run.send(block('freeze'))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.settled()
    run.machine.stop()

    const view = await observed(records)
    expect(view.upstream).toEqual({ state: 'waiting', step: 'tickets', on: 'retry', reason: 'freeze' })
    expect(view.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: 'implement',
        on: 'retry',
        reason: 'freeze',
        graph: 'ticket',
        retrySteps: RETRY_STEPS,
      },
      { ticket: id.SECOND_TICKET, state: 'not started', after: [id.FIRST_TICKET] },
    ])
    expect(eventLines(records, id.FIRST_TICKET)).toEqual([
      { kind: 'event', event: { type: 'block', reason: 'freeze', byFeature: true, step: 'implement' } },
    ])
    expect(records.lines(id.SECOND_TICKET)).toEqual([])

    const { run: again } = resumedIdle(records, { '01:implement': ['hang'] })
    await ticketAt(again.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await settle()
    expect(again.divergence()).toBeUndefined()
    expect(again.machine.getSnapshot().context.held?.tickets).toEqual([id.FIRST_TICKET])

    await again.send({ type: 'retry' })
    await again.settled()
    again.machine.stop()
    const afterRetry = await observed(records)
    expect(afterRetry.upstream).toEqual({ state: 'done' })
    expect(afterRetry.tickets[0]).toMatchObject({
      ticket: id.FIRST_TICKET,
      state: 'running',
      step: 'implement',
      attempt: 2,
    })
  })

  it('replays a feature block only once the ticket it parked, started after the first finished, has started', async () => {
    const pipeline = aPipeline({
      upstream: auto,
      delivery: {
        graphs: {
          default: {
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const records = fakeRecords()
    const script = {
      ...tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, [id.FIRST_TICKET]]),
      '02:implement': ['hang' as const],
    }
    const run = await startRecorded(pipeline, { runner: fakeRunner(script).runner, records })
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'implement.running' })
    await run.send(block('freeze'))
    await ticketAt(run.machine, { ticket: id.SECOND_TICKET, path: 'BLOCK' })
    await run.settled()
    run.machine.stop()

    const { run: again } = resumedIdle(records, { '02:implement': ['hang'] })
    await ticketAt(again.machine, { ticket: id.SECOND_TICKET, path: 'BLOCK' })
    await settle()
    expect(again.divergence()).toBeUndefined()
    expect(again.replaying()).toEqual([])
    expect(again.machine.getSnapshot().context.held?.tickets).toEqual([id.SECOND_TICKET])
  })

  it('replays a block of the feature’s own step', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: auto }), {
      runner: fakeRunner({ tickets: ['hang'] }).runner,
      records,
    })
    await at(run.machine, 'tickets.running')
    await run.send(block('plan first'))
    await at(run.machine, 'BLOCK')
    await run.settled()
    run.machine.stop()
    const view = await observed(records)
    expect(view.upstream).toEqual({ state: 'waiting', step: 'tickets', on: 'retry', reason: 'plan first' })
  })
})

describe('the status of a block', () => {
  it('shows a parked ticket waiting for a retry, with its reason', async () => {
    const records = fakeRecords()
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner: fakeRunner(oneTicket).runner, records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await run.send(ticketBlock(id.FIRST_TICKET, 'review later'))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.settled()
    run.machine.stop()
    const view = await observed(records)
    expect(view.tickets).toEqual([
      {
        ticket: id.FIRST_TICKET,
        state: 'waiting',
        step: 'human-review',
        on: 'retry',
        reason: 'review later',
        graph: 'ticket',
        retrySteps: RETRY_STEPS,
      },
    ])
  })
})

describe('allowing a ticket to write outside its scope', () => {
  const scoped = aPipeline({
    upstream: auto,
    maxCrashes: 0,
    scopes: { implement: { write: ['src/**'] } },
  })
  const allow = (paths: string[], ticket = id.FIRST_TICKET) => ({
    type: 'ticket' as const,
    ticket,
    event: { type: 'allow' as const, paths, by: 'Ada' },
  })
  const withCopy = (runner: StepRunner): StepRunner => ({ ...runner, workingCopy: fakeWorkingCopy({}).workingCopy })

  it('retries a crashed step, as its next attempt, with the paths in the context and the record', async () => {
    const records = fakeRecords()
    const { runner, attempts } = fakeRunner({ ...oneTicket, implement: [new Error('died')] })
    const run = await startRecorded(scoped, { runner: withCopy(runner), records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.failed' })

    await run.send(allow(['.github/x.yml']))
    const again = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(again.context.allowed).toEqual(['.github/x.yml'])
    expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
    expect(records.lines(id.FIRST_TICKET)).toContainEqual({
      kind: 'event',
      event: { type: 'allow', paths: ['.github/x.yml'], by: 'Ada', step: 'implement' },
    })
  })

  it('retries a blocked step', async () => {
    const { runner, calls, attempts } = fakeRunner({
      ...oneTicket,
      implement: [{ result: 'blocked', error: 'needs .github' }],
    })
    const run = await startRecorded(scoped, { runner: withCopy(runner), records: fakeRecords() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.blocked' })

    await run.send(allow(['.github/**']))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.filter((call) => call.ref.step === 'implement').at(-1)?.writeScope).toEqual(['src/**', '.github/**'])
    expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2])
  })

  it('retries the step of a ticket parked in BLOCK, and accumulates the allowances without duplicates', async () => {
    const { runner, attempts } = fakeRunner({ ...oneTicket, implement: ['hang', 'hang', 'hang'] })
    const run = await startRecorded(scoped, { runner: withCopy(runner), records: fakeRecords() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })

    await run.send(allow(['a.yml', 'b.yml']))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    await run.send(ticketBlock(id.FIRST_TICKET))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.send(allow(['b.yml', 'c.yml']))
    const again = await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.running' })
    expect(again.context.allowed).toEqual(['a.yml', 'b.yml', 'c.yml'])
    expect(attempts(id.FIRST_TICKET, 'implement')).toEqual([1, 2, 3])
  })

  it.each([
    ['the feature', { type: 'allow' as const, paths: ['a.yml'], by: 'Ada' }],
    ['a ticket that waits on no retry', allow(['a.yml'])],
    ['a ticket that does not exist', allow(['a.yml'], id.SECOND_TICKET)],
  ])('refuses an allowance for %s', async (_title, command) => {
    const run = await startRecorded(scoped, { runner: withCopy(fakeRunner(oneTicket).runner), records: fakeRecords() })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'human-review' })

    await expect(run.send(command)).rejects.toThrow('takes no allow now')
  })

  it('refuses an allowance of paths that a record could not hold, before it writes a line', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ ...oneTicket, implement: [new Error('died')] })
    const run = await startRecorded(scoped, { runner: withCopy(runner), records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'implement.failed' })

    await expect(run.send(allow(['../x.yml']))).rejects.toThrow(/no `\.\.` segment/)
    expect(records.lines(id.FIRST_TICKET)).not.toContainEqual(expect.objectContaining({ kind: 'event' }))
  })

  it('replays the allowance into fresh machines, with the recorded pipeline untouched', async () => {
    const records = fakeRecords()
    const pipeline = aPipeline({
      upstream: auto,
      delivery: { graphs: { ticket: { maxFailures: 0 } } },
      scopes: { implement: { write: ['src/**'] } },
    })
    const { runner } = fakeRunner({ ...oneTicket, implement: [{ result: 'failed' }], validate: ['hang'] })
    const run = await startRecorded(pipeline, { runner: withCopy(runner), records })
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await run.send(allow(['.github/x.yml']))
    await ticketAt(run.machine, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    run.machine.stop()

    const again = fakeRunner({ ...oneTicket, validate: [{ result: 'failed' }] })
    const resumedRun = resumed(withCopy(again.runner), { records })
    await until(() => again.calls.length > 0)
    const parked = await ticketAt(resumedRun.machine, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    expect(resumedRun.divergence()).toBeUndefined()
    expect(parked.context.allowed).toEqual(['.github/x.yml'])
    expect(again.calls.map((call) => call.ref.step)).toEqual(['validate'])
    expect(parked.context.pipeline.scopes).toEqual({ implement: { write: ['src/**'] } })
    resumedRun.machine.stop()
  })
})
