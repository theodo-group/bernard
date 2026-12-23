import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { tickets } from '@bernard/contracts/core/prompts/tickets'
import { DecisionId, StepId } from '@bernard/contracts/ids'
import { defineAgent } from '@bernard/contracts/prompt/subagent'
import { fakeRecords, fakeRunner, fakeWorkingCopy } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, MERGED_DELIVERY, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { StepCrash, type StepRunner } from '#orchestrator/ports.ts'
import { attemptDir } from '#orchestrator/record/layout.ts'
import { commandOutcome } from '#orchestrator/session/command-step.ts'
import { activePaths, isAt } from '#orchestrator/status/status.ts'
import type { StepOutcome, StepRequest } from '#orchestrator/step/step.ts'
import { answersOf, at, historyOf, oneTicket, start, startRecorded, TWO_TICKETS, ticketAt, until } from './helpers.ts'

describe('feature pipeline', () => {
  it('runs a feature from research to its reviewed tickets', async () => {
    const { runner, calls, steps } = fakeRunner({
      ...TWO_TICKETS,
      '01:validate': [{ result: 'failed' }],
      '01:code-review': [{ result: 'failed' }],
    })
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)

    await at(actor, 'spec-review')
    actor.send({ type: 'gate.changesRequested', feedback: 'Split the second use case.' })
    await waitFor(actor, (s) => isAt(s, 'spec-review') && calls.some((c) => c.feedback !== undefined))
    expect(calls.at(-1)).toMatchObject({ ref: { step: 'spec' }, feedback: 'Split the second use case.' })

    actor.send({ type: 'pr.merged' })
    await at(actor, 'plan.with-human')
    actor.send({ type: 'step.completed', outcome: anOutcome() })

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(actor.getSnapshot().children[ActorId.forTicket(id.FEATURE, id.SECOND_TICKET).machineId]).toBeUndefined()
    expect(steps(id.FIRST_TICKET)).toEqual([
      'implement',
      'validate',
      'implement',
      'validate',
      'code-review',
      'apply-review',
      'code-review',
      'pull-request',
    ])

    // The team acts on its own review: the factory does not touch the ticket again.
    const ticketCalls = () =>
      calls.filter((call) => call.ref.actorId.ticket === id.FIRST_TICKET && call.ref.step !== 'report')
    const callsBefore = ticketCalls().length
    actor.send({
      type: 'ticket',
      ticket: id.FIRST_TICKET,
      event: { type: 'gate.changesRequested', feedback: 'Rename the total.' },
    })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })
    expect(ticketCalls()).toHaveLength(callsBefore)

    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.SECOND_TICKET, event: { type: 'gate.approved' } })

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(steps()).toEqual(['research', 'spec', 'spec (revise)', 'tickets', 'ready-for-review--describe'])
    expect(actor.getSnapshot().context).toMatchObject({ done: ['01', '02'], merged: ['01'] })
    expect(historyOf(actor.getSnapshot(), 'spec').map((attempt) => attempt.attempt)).toEqual([1, 2])
    expect(historyOf(actor.getSnapshot(), 'plan')).toEqual([{ step: 'plan', attempt: 1, result: 'passed' }])
  })

  it('runs the tickets step alone, then delivers its tickets, when the pipeline declares no upstream', async () => {
    const { runner, steps } = fakeRunner(oneTicket)
    const actor = start(aPipeline(), runner)

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps()).toEqual(['tickets'])
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(steps()).toEqual(['tickets', 'ready-for-review--describe'])
    expect(actor.getSnapshot().context.done).toEqual([id.FIRST_TICKET])
  })

  describe('a pipeline whose upstream declares a tickets command', () => {
    const pipeline = aPipeline({
      upstream: {
        start: 'spec',
        steps: {
          spec: { prompt: 'spec', onPass: 'tickets' },
          tickets: { command: 'bernard optimise tickets', timeout: '30s', onPass: 'DELIVER' },
        },
      },
    })

    const ticketsStepRunner = (outcome: Partial<StepOutcome> | { text: string }) => {
      const calls: StepRequest[] = []
      const runner: StepRunner = {
        run: async (request) => {
          calls.push(request)
          if (request.ref.step !== 'tickets') {
            return { outcome: { result: 'passed', decisions: [] } }
          }
          if ('text' in outcome) {
            const answered = commandOutcome({
              code: 0,
              text: outcome.text,
              request: { ...request, timeout: 30_000 },
              resultFile: 'result.json',
            })
            if ('crash' in answered) {
              throw new Error(answered.crash)
            }
            return { outcome: answered.outcome }
          }
          return { outcome: { result: 'passed', decisions: [], ...outcome } }
        },
      }
      return { runner, calls }
    }

    it('requests a command step for tickets, and records the tickets of its handoff', async () => {
      const { runner, calls } = ticketsStepRunner({
        text: JSON.stringify({ handoff: { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] } }),
      })
      const actor = start(pipeline, runner)

      await at(actor, 'delivering')
      const request = calls.find((call) => call.ref.step === 'tickets')
      expect(request).toMatchObject({ command: 'bernard optimise tickets', timeout: 30_000 })
      expect(request).not.toHaveProperty('prompt')
      expect(actor.getSnapshot().context.tickets).toMatchObject([{ id: id.FIRST_TICKET, dependsOn: [] }])
    })

    it('requests the script of a tickets script step', async () => {
      const { runner, calls } = ticketsStepRunner({ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] })
      const actor = start(
        aPipeline({
          upstream: {
            start: 'spec',
            steps: { spec: { prompt: 'spec', onPass: 'tickets' }, tickets: { script: 'split.sh', onPass: 'DELIVER' } },
          },
        }),
        runner,
      )

      await at(actor, 'delivering')
      const request = calls.find((call) => call.ref.step === 'tickets')
      expect(request).toMatchObject({ script: 'split.sh' })
      expect(request).not.toHaveProperty('command')
      expect(request).not.toHaveProperty('prompt')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'spec',
        'tickets',
      ])
    })

    it('runs a failing command again until its failures are spent, then parks the feature', async () => {
      const { runner, calls } = ticketsStepRunner({ result: 'failed', error: 'no feature to analyse' })
      const actor = start(pipeline, runner)

      await at(actor, 'BLOCK')
      expect(calls.filter((call) => call.ref.step === 'tickets')).toHaveLength(3)
      expect(actor.getSnapshot().context.steps[StepId.parse('tickets')]?.error).toBe('no feature to analyse')
    })
  })

  it('requests an agent session for tickets when the pipeline sets no command', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const actor = start(aPipeline({ upstream: aLinearUpstream('spec') }), runner)

    await at(actor, 'delivering')
    expect(calls.find((call) => call.ref.step === 'tickets')).toMatchObject({
      prompt: { freeText: true },
      handoff: 'tickets',
    })
  })

  it('requests an upstream step with the record of its prompt and the names of its subagents, never their text', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const reviewer = defineAgent({
      name: 'spec-reviewer',
      description: 'Reviews the spec.',
      prompt: 'Review the spec.',
    })
    const upstream = {
      start: 'research',
      steps: {
        research: { prompt: 'Research the feature.', onPass: 'spec' },
        spec: { prompt: 'Write the spec.', subagents: [reviewer], onPass: 'tickets' },
        tickets: { prompt: tickets(), onPass: 'DELIVER' },
      },
    }
    const actor = start(aPipeline({ upstream }), runner)

    await at(actor, 'delivering')
    const upstreamCalls = calls.filter((call) => call.ref.actorId.ticket === undefined)
    expect(upstreamCalls.map(({ ref, prompt, subagents }) => [ref.step, prompt, subagents])).toEqual([
      ['research', { freeText: true }, []],
      ['spec', { freeText: true }, ['spec-reviewer']],
      ['tickets', { params: {} }, []],
    ])
    expect(upstreamCalls.every((call) => call.graph === undefined)).toBe(true)
  })

  it('puts the effort of a step in its request, on an upstream, a tickets and a ticket step', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const upstream = {
      start: 'research',
      steps: {
        research: { prompt: 'research', effort: 'low', onPass: 'plan' },
        plan: { prompt: 'plan', effort: 'high', onPass: 'tickets' },
        tickets: { prompt: 'tickets', effort: 'max', onPass: 'DELIVER' },
      },
    }
    const delivery = {
      graphs: {
        default: {
          steps: {
            implement: { prompt: 'implement', onPass: 'report', effort: 'xhigh' },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
      },
    }
    const actor = start(aPipeline({ upstream, delivery }), runner)

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    const effortOf = (step: string) => {
      const call = calls.find((request) => request.ref.step === step)
      return call && 'effort' in call ? call.effort : undefined
    }
    expect(['research', 'plan', 'tickets', 'implement'].map(effortOf)).toEqual(['low', 'high', 'max', 'xhigh'])
  })

  it('puts no effort in the request of a step that sets none', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const actor = start(aPipeline({ upstream: aLinearUpstream('spec') }), runner)

    await at(actor, 'delivering')
    expect(calls.find((call) => call.ref.step === 'spec')).not.toHaveProperty('effort')
  })

  describe('a pipeline that declares the tickets step', () => {
    const declared = { prompt: 'Split the bug into tickets.', model: 'fast', onPass: 'DELIVER' }
    const upstreamOf = (...before: string[]) => ({
      start: before[0] ?? 'tickets',
      steps: { ...aLinearUpstream(...before).steps, tickets: declared },
    })
    const pipeline = aPipeline({ upstream: upstreamOf('spec') })
    const scripted = { tickets: TWO_TICKETS.tickets }

    it('runs its prompt and model under the id and the handoff tickets, then delivers the tickets it returns', async () => {
      const { runner, calls, steps } = fakeRunner(scripted)
      const actor = start(pipeline, runner)

      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(steps()).toEqual(['spec', 'tickets'])
      expect(calls.find((call) => call.ref.step === 'tickets')).toMatchObject({
        ref: { step: 'tickets' },
        prompt: { freeText: true },
        handoff: 'tickets',
        tier: 'fast',
      })
      expect(actor.getSnapshot().context.tickets.map((t) => t.id)).toEqual([id.FIRST_TICKET, id.SECOND_TICKET])
    })

    it('runs the handoff tickets and no model when it sets none', async () => {
      const { runner, calls } = fakeRunner(TWO_TICKETS)
      const actor = start(aPipeline({ upstream: aLinearUpstream('spec') }), runner)

      await at(actor, 'delivering')
      const request = calls.find((call) => call.ref.step === 'tickets')
      expect(request).toMatchObject({ handoff: 'tickets' })
      expect(request).not.toHaveProperty('tier')
    })

    it('starts at tickets when it is the only upstream step', async () => {
      const { runner, steps } = fakeRunner(scripted)
      const actor = start(aPipeline({ upstream: upstreamOf() }), runner)

      await at(actor, 'delivering')
      expect(steps()).toEqual(['tickets'])
    })

    it('fails when it returns no ticket, and parks the feature once its failures are spent', async () => {
      const { runner } = fakeRunner({ tickets: [{ tickets: [] }] })
      const actor = start(pipeline, runner)

      await at(actor, 'BLOCK')
      expect(actor.getSnapshot().context.steps[StepId.parse('tickets')]?.error).toContain(
        'the tickets step passed without returning any ticket',
      )
    })
  })

  it.each([
    ['no tickets key', {}],
    ['an empty list', { tickets: [] }],
  ])('fails a tickets step that passes with %s instead of delivering the feature', async (_case, outcome) => {
    const { runner } = fakeRunner({ tickets: [outcome] })
    const pipeline = aPipeline({ upstream: aLinearUpstream('spec') })
    const actor = start(pipeline, runner)

    await at(actor, 'BLOCK')
    expect(actor.getSnapshot().status).toBe('active')
    expect(actor.getSnapshot().context.steps[StepId.parse('tickets')]?.error).toContain(
      'the tickets step passed without returning any ticket',
    )
  })

  it('delivers a feature with no ticket through a downstream that ends on report', async () => {
    const { runner, steps } = fakeRunner({ tickets: [{ tickets: [] }] })
    const actor = start(
      aPipeline({
        upstream: aLinearUpstream(),
        downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
      }),
      runner,
    )

    await at(actor, 'done')
    expect(steps()).toEqual(['tickets', 'report'])
  })

  it('parks a step on its decisions until a human changes one, then reruns it with the answers', async () => {
    const decision = { id: DecisionId.parse('q1'), question: 'Round half up?', choice: 'Yes', why: 'The spec says so.' }
    const { runner, calls } = fakeRunner({ research: [{ decisions: [decision] }] })
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)

    await at(actor, 'research.awaitingAnswers')
    actor.send({ type: 'decisions.answered', answers: answersOf({ q1: 'No' }) })
    await at(actor, 'spec-review')
    expect(calls[1]).toMatchObject({ ref: { step: 'research' }, answers: answersOf({ q1: 'No' }) })
  })

  async function decidedAndLogged() {
    const decision = { id: DecisionId.parse('q1'), question: 'Round half up?', choice: 'Yes', why: 'The spec says so.' }
    const pipeline = aPipeline({
      decisions: 'decide-and-log',
      upstream: {
        start: 'research',
        steps: {
          research: { prompt: 'research', onPass: 'spec' },
          spec: { prompt: 'spec', onPass: 'spec-review' },
          'spec-review': { gate: true, policy: 'decide-and-log', onPass: 'tickets' },
          tickets: { prompt: 'tickets', onPass: 'DELIVER' },
        },
      },
    })
    const { runner, calls } = fakeRunner({
      research: [{ decisions: [decision] }],
      tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }],
    })
    const actor = start(pipeline, runner)
    await at(actor, 'delivering')
    return { actor, calls, decision }
  }

  it('decides and logs instead of waiting, under a decide-and-log policy', async () => {
    const { actor, decision } = await decidedAndLogged()

    expect(actor.getSnapshot().context.decisions).toEqual([
      {
        step: 'research',
        kind: 'agent',
        attempt: 1,
        ...decision,
        status: 'taken-alone',
        detail: 'Round half up? Yes',
      },
      { step: 'spec-review', kind: 'auto-approval', detail: 'approved without a human, per the gate policy' },
    ])
  })

  it("tells a ticket's step the decisions its feature took", async () => {
    const { actor, calls } = await decidedAndLogged()

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.find((call) => call.ref.actorId.ticket === id.FIRST_TICKET)?.decisions).toEqual([
      { step: 'research', id: 'q1', question: 'Round half up?', choice: 'Yes', why: 'The spec says so.' },
    ])
  })

  it('holds a gate step with no policy for a human: it logs no decision', async () => {
    const pipeline = aPipeline({
      upstream: {
        start: 'spec',
        steps: {
          spec: { prompt: 'spec', onPass: 'spec-review' },
          'spec-review': { gate: true, onPass: 'tickets' },
          tickets: { prompt: 'tickets', onPass: 'DELIVER' },
        },
      },
    })
    const actor = start(pipeline, fakeRunner({}).runner)

    await at(actor, 'spec-review')
    expect(actor.getSnapshot().context.decisions).toEqual([])
  })

  it('reruns a crashed step, then parks it until a human relaunches it, with an attempt of its own each', async () => {
    const crash = new Error('harness crashed')
    const { runner, calls } = fakeRunner({ research: [crash, crash, crash] })
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)

    await at(actor, 'research.failed')
    expect(calls).toHaveLength(3)
    expect(actor.getSnapshot().context.steps[id.defaultStep('research')]?.error).toBe('Error: harness crashed')
    expect(historyOf(actor.getSnapshot(), 'research').map(({ result }) => result)).toEqual([
      'crashed',
      'crashed',
      'crashed',
    ])

    actor.send({ type: 'retry' })
    await at(actor, 'spec-review')
    const analyses = calls.filter((call) => call.ref.step === 'research')
    expect(analyses.map((c) => c.ref.attempt)).toEqual([1, 2, 3, 4])
    expect(analyses.map((c) => attemptDir('docs/features', c.ref))).toEqual([
      'docs/features/invoices/.pipeline/feature/research-1',
      'docs/features/invoices/.pipeline/feature/research-2',
      'docs/features/invoices/.pipeline/feature/research-3',
      'docs/features/invoices/.pipeline/feature/research-4',
    ])
    expect(historyOf(actor.getSnapshot(), 'research').at(-1)).toEqual({
      step: 'research',
      attempt: 4,
      result: 'passed',
    })
  })

  it('tells the caller of each crash of a step, with the request that crashed', async () => {
    const crash = new Error('harness crashed')
    const { runner } = fakeRunner({ research: [crash, crash] })
    const crashed: Array<[number, string]> = []
    const actor = createActor(
      createFeatureMachine(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
        runner,
        onCrash: (request, error) => crashed.push([request.ref.attempt, error.message]),
      }),
      {
        input: {
          actorId: new ActorId(id.FEATURE),
          naming: DEFAULT_BRANCH_NAMING,
          pipeline: aPipeline({ upstream: REVIEWED_UPSTREAM }),
        },
      },
    ).start()

    await at(actor, 'spec-review')

    expect(crashed).toEqual([
      [1, 'harness crashed'],
      [2, 'harness crashed'],
    ])
  })

  it('tells a crash that is not an Error with a readable message', async () => {
    const { runner: passing } = fakeRunner()
    let rejected = false
    const runner: StepRunner = {
      run: (request, options) => {
        if (request.ref.step === 'research' && !rejected) {
          rejected = true
          return Promise.reject('harness gone')
        }
        return passing.run(request, options)
      },
    }
    const crashed: Array<[number, string]> = []
    const actor = createActor(
      createFeatureMachine(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
        runner,
        onCrash: (request, error) => crashed.push([request.ref.attempt, error.message]),
      }),
      {
        input: {
          actorId: new ActorId(id.FEATURE),
          naming: DEFAULT_BRANCH_NAMING,
          pipeline: aPipeline({ upstream: REVIEWED_UPSTREAM }),
        },
      },
    ).start()

    await at(actor, 'spec-review')

    expect(crashed).toEqual([[1, 'harness gone']])
  })

  it('does not tell a crash of a step a human blocked while it ran', async () => {
    const runner: StepRunner = {
      run: (_, { signal } = {}) =>
        new Promise<never>((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new Error('aborted by the block'))),
        ),
    }
    const crashed: string[] = []
    const actor = createActor(
      createFeatureMachine(aPipeline({ upstream: REVIEWED_UPSTREAM }), {
        runner,
        onCrash: (_, error) => crashed.push(error.message),
      }),
      {
        input: {
          actorId: new ActorId(id.FEATURE),
          naming: DEFAULT_BRANCH_NAMING,
          pipeline: aPipeline({ upstream: REVIEWED_UPSTREAM }),
        },
      },
    ).start()
    await at(actor, 'research.running')

    actor.send({ type: 'block', reason: 'wait' })
    await at(actor, 'BLOCK')
    await new Promise((resolve) => setTimeout(resolve))

    expect(crashed).toEqual([])
  })

  it('blocks a step failed by its crashes without counting a second attempt, so that the retry is the next one', async () => {
    const crash = new Error('harness crashed')
    const { runner, calls } = fakeRunner({ research: [crash, crash, crash] })
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)
    await at(actor, 'research.failed')

    actor.send({ type: 'block', reason: 'wait' })
    await at(actor, 'BLOCK')
    actor.send({ type: 'retry' })
    await at(actor, 'spec-review')

    const analyses = calls.filter((call) => call.ref.step === 'research')
    expect(analyses.map((c) => c.ref.attempt)).toEqual([1, 2, 3, 4])
    expect(historyOf(actor.getSnapshot(), 'research').map(({ result }) => result)).toEqual([
      'crashed',
      'crashed',
      'crashed',
      'passed',
    ])
  })

  it('parks a blocked step until a human retries it', async () => {
    const { runner, calls } = fakeRunner({ research: [{ result: 'blocked', failureClass: 'missing-access' }] })
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)

    await at(actor, 'research.blocked')
    expect(actor.getSnapshot().context.steps[id.defaultStep('research')]?.last?.failureClass).toBe('missing-access')

    actor.send({ type: 'retry' })
    await at(actor, 'spec-review')
    expect(calls[1]).toMatchObject({ ref: { step: 'research', attempt: 2 } })
    expect(calls[1]?.failures).toBeUndefined()
  })
})

const oneTicketOf = (graph: string) => ({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph }] }] })

describe('an upstream that ends the feature', () => {
  const Audit = {
    audit: { prompt: 'Do the step.', onPass: 'audit-review' },
    'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
    report: { prompt: 'Do the step.', onPass: 'DONE' },
  }

  function startEnding(upstream: Record<string, unknown>, given: Parameters<typeof fakeRunner>[0] = {}) {
    const fake = fakeRunner(given)
    const tracked: unknown[] = []
    const pipeline = aPipeline({ upstream, delivery: MERGED_DELIVERY })
    const actor = createActor(
      createFeatureMachine(pipeline, {
        runner: fake.runner,
        tracks: {
          track: async (tickets) => {
            tracked.push(tickets)
            return {}
          },
        },
      }),
      { input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline } },
    )
    const visited = new Set<string>()
    actor.subscribe(({ value }) => {
      for (const path of activePaths(value)) {
        visited.add(path.split('.')[0] ?? '')
      }
    })
    actor.start()
    return { ...fake, actor, tracked, visited }
  }

  it('ends on report after its gate: no tracking, no ticket, no downstream, nothing landed', async () => {
    const { actor, steps, commands, tracked, visited } = startEnding({ start: 'audit', steps: Audit })

    await at(actor, 'audit-review')
    actor.send({ type: 'gate.approved' })
    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    expect(steps()).toEqual(['audit', 'report'])
    expect(commands).toEqual([])
    expect(tracked).toEqual([])
    expect([...visited]).toEqual(['audit', 'audit-review', 'report', 'done'])
    expect(actor.getSnapshot().children).toEqual({})
    expect(actor.getSnapshot().context).toMatchObject({ tickets: [], started: [], done: [], merged: [] })
  })

  it('ends on ready-for-review: it opens the pull request of the feature, then runs no downstream', async () => {
    const { actor, steps, commands, tracked, visited } = startEnding({
      start: 'audit',
      steps: {
        audit: { prompt: 'Do the step.', onPass: 'end' },
        end: { segment: 'ready-for-review', exits: { ready: 'DONE' } },
      },
    })

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    expect(steps()).toEqual(['audit', 'end--describe'])
    expect(commands).toMatchObject([{ ref: { step: 'end--publish' }, command: 'bernard ready-for-review' }])
    expect(commands[0]?.ref.actorId.ticket).toBeUndefined()
    expect(tracked).toEqual([])
    expect([...visited]).toEqual(['audit', 'end--describe', 'end--publish', 'done'])
    expect(actor.getSnapshot().context.tickets).toEqual([])
  })

  it('ends on merge: it lands the feature, then runs no downstream', async () => {
    const { actor, steps, commands, tracked, visited } = startEnding({
      start: 'audit',
      steps: { audit: { prompt: 'Do the step.', onPass: 'end' }, end: { segment: 'merge', exits: { merged: 'DONE' } } },
    })

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    expect(steps()).toEqual(['audit', 'end--prepare'])
    expect(commands).toMatchObject([{ ref: { step: 'end--land' }, command: 'bernard merge' }])
    expect(commands[0]?.ref.actorId.ticket).toBeUndefined()
    expect(tracked).toEqual([])
    expect([...visited]).toEqual(['audit', 'end--prepare', 'end--land', 'done'])
  })

  it('ends the feature with no tickets when the scope check of a graph with tickets passes to DONE', async () => {
    const { actor, steps, tracked, visited } = startEnding(
      {
        start: 'report',
        steps: {
          report: { prompt: 'Do the step.', onPass: 'DONE', onFail: 'tickets' },
          tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
        },
      },
      oneTicket,
    )

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    expect(steps()).toEqual(['report'])
    expect(tracked).toEqual([])
    expect([...visited]).toEqual(['report', 'done'])
    expect(actor.getSnapshot().context.tickets).toEqual([])
  })

  it('ends the feature with no tickets when the scope check of a graph with tickets runs out of failures', async () => {
    const { actor, steps, tracked, visited } = startEnding(
      {
        start: 'report',
        steps: {
          report: { prompt: 'Do the step.', onPass: 'tickets', maxFailures: 1, onExhausted: 'DONE' },
          tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
        },
      },
      { ...oneTicket, report: [{ result: 'failed' }, { result: 'failed' }] },
    )

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    expect(steps()).toEqual(['report', 'report'])
    expect(tracked).toEqual([])
    expect([...visited]).toEqual(['report', 'done'])
  })

  it('still delivers the tickets when the scope check of a graph with tickets passes to them', async () => {
    const { actor, steps } = startEnding(
      {
        start: 'report',
        steps: {
          report: { prompt: 'Do the step.', onPass: 'tickets', onExhausted: 'DONE' },
          tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
        },
      },
      oneTicket,
    )

    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(steps()).toEqual(['report', 'tickets'])
  })
})

describe('several ticket graphs', () => {
  const graphs = aPipeline({
    upstream: aLinearUpstream('plan'),
    delivery: {
      graphs: {
        backend: {
          description: 'backend tickets',
          steps: {
            implement: { prompt: 'implement', onPass: 'validate' },
            validate: { prompt: 'validate', onPass: 'report' },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
        frontend: {
          description: 'frontend tickets',
          start: 'design',
          steps: { design: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
        },
      },
    },
  })

  it('delivers each ticket through the graph it names', async () => {
    const { runner, steps } = fakeRunner({
      tickets: [
        {
          tickets: [
            { id: id.FIRST_TICKET, dependsOn: [], graph: 'backend' },
            { id: id.SECOND_TICKET, dependsOn: [], graph: 'frontend' },
          ],
        },
      ],
    })
    const actor = start(graphs, runner)
    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(steps(id.FIRST_TICKET)).toEqual(['implement', 'validate', 'report'])
    expect(steps(id.SECOND_TICKET)).toEqual(['design', 'report'])
  })

  describe('the graphs in the request of the tickets step', () => {
    const scoped = aPipeline({
      upstream: aLinearUpstream('plan'),
      scopes: { implement: { write: ['src/**'] }, 'review--code-review': { write: ['reviews/**'] } },
      delivery: {
        segments: {
          review: {
            start: 'code-review',
            exits: ['reviewed'],
            steps: {
              'code-review': { prompt: 'code-review', onPass: 'reviewed', onFail: 'apply-review' },
              'apply-review': { prompt: 'apply-review', onPass: 'code-review' },
            },
          },
        },
        graphs: {
          backend: {
            description: 'server code',
            steps: {
              implement: { prompt: 'implement', onPass: 'validate' },
              validate: { prompt: 'validate', onPass: 'review', onFail: 'implement' },
              review: { segment: 'review', exits: { reviewed: 'merge' } },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
          frontend: {
            description: 'screens',
            start: 'design',
            steps: {
              design: { prompt: 'implement', onPass: 'human-review' },
              'human-review': { gate: true, onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
          hotfix: {
            description: 'urgent fixes',
            steps: {
              implement: { prompt: 'implement', onPass: 'validate' },
              validate: {
                prompt: 'validate',
                onPass: 'pull-request',
                onFail: { regression: 'fix', lint: 'pull-request' },
              },
              fix: { prompt: 'implement', onPass: 'validate' },
              'pull-request': { prompt: 'pull-request', onPass: 'human-review' },
              'human-review': { gate: true, onPass: 'report', onChanges: 'rework' },
              rework: { prompt: 'implement', onPass: 'human-review' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })

    it('lists each graph, in declaration order, with its steps from the start, their scopes and how it ends', async () => {
      const { runner, calls } = fakeRunner(oneTicketOf('backend'))
      const actor = start(scoped, { ...runner, workingCopy: fakeWorkingCopy({}).workingCopy })
      await at(actor, 'delivering')

      expect(calls.find((call) => call.ref.step === 'tickets')?.graphs).toEqual([
        {
          name: 'backend',
          description: 'server code',
          steps: [
            { id: 'implement', scope: ['src/**'] },
            { id: 'validate' },
            { id: 'review--code-review', scope: ['reviews/**'] },
            { id: 'merge--prepare' },
            { id: 'review--apply-review' },
            { id: 'merge--land' },
            { id: 'merge--ci-fix' },
          ],
          ending: 'merge',
        },
        {
          name: 'frontend',
          description: 'screens',
          steps: [{ id: 'design' }, { id: 'human-review' }, { id: 'report' }],
          ending: 'report',
        },
        {
          name: 'hotfix',
          description: 'urgent fixes',
          steps: [
            { id: 'implement', scope: ['src/**'] },
            { id: 'validate' },
            { id: 'pull-request' },
            { id: 'fix' },
            { id: 'human-review' },
            { id: 'report' },
            { id: 'rework' },
          ],
          ending: 'report',
        },
      ])
    })

    it('puts no graphs in the request of an upstream step but the tickets step, nor of a ticket step', async () => {
      const named = aPipeline({
        upstream: aLinearUpstream('plan'),
        delivery: {
          graphs: {
            backend: {
              start: 'build',
              steps: { build: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
            },
          },
        },
      })
      const { runner, calls } = fakeRunner(oneTicketOf('backend'))
      const actor = start(named, { ...runner, workingCopy: fakeWorkingCopy({}).workingCopy })
      await at(actor, 'delivering')

      await until(() => calls.some((call) => call.ref.actorId.ticket !== undefined && call.ref.step === 'build'))
      expect(calls.filter((call) => call.ref.step !== 'tickets' && 'graphs' in call)).toEqual([])
      expect(
        calls.find((call) => call.ref.actorId.ticket === undefined && call.ref.step === 'tickets')?.graphs,
      ).toHaveLength(1)
    })

    it('puts the graphs in the request of a declared tickets step', async () => {
      const upstream = {
        start: 'spec',
        steps: {
          spec: { prompt: 'spec', onPass: 'tickets' },
          tickets: { prompt: 'bugfix-tickets', onPass: 'DELIVER' },
        },
      }
      const pipeline = aPipeline({ upstream, delivery: scoped.delivery })
      const { runner, calls } = fakeRunner({ tickets: oneTicketOf('backend').tickets })
      const actor = start(pipeline, runner)
      await at(actor, 'delivering')

      expect(calls.find((call) => call.ref.step === 'tickets')?.graphs?.map((graph) => graph.name)).toEqual([
        'backend',
        'frontend',
        'hotfix',
      ])
    })
  })

  it('fails the tickets step on an undeclared graph, then on a missing one, retries it on its own, and delivers once corrected', async () => {
    const { runner, calls, steps } = fakeRunner({
      tickets: [
        { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph: 'mobile' }] },
        { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] },
        { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph: 'frontend' }] },
      ],
    })
    const actor = start(graphs, runner)

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    const requests = calls.filter((call) => call.ref.step === 'tickets')
    expect(requests[0]?.failures).toBeUndefined()
    expect(requests[1]?.failures?.[0]).toMatchObject({ class: 'invalid-tickets' })
    expect(requests[1]?.failures?.[0]?.error).toContain('"mobile", which is not declared')
    expect(requests[1]?.failures?.[0]?.error).toContain('the declared graphs are "backend", "frontend"')
    expect(requests[2]?.failures?.[0]).toMatchObject({ class: 'invalid-tickets' })
    expect(requests[2]?.failures?.[0]?.error).toContain('names no graph, and there are several')
    expect(requests[2]?.failures?.[0]?.error).toContain('the declared graphs are "backend", "frontend"')
    expect(steps(id.FIRST_TICKET)).toEqual(['design', 'report'])
  })

  it('fails the tickets step on tickets it cannot schedule, retries it with the reason, and delivers once corrected', async () => {
    const { runner, calls, steps } = fakeRunner({
      tickets: [
        { tickets: [{ id: id.FIRST_TICKET, dependsOn: [id.FIRST_TICKET], graph: 'frontend' }] },
        { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph: 'frontend' }] },
      ],
    })
    const actor = start(graphs, runner)

    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    const requests = calls.filter((call) => call.ref.step === 'tickets')
    expect(requests[1]?.failures?.[0]).toMatchObject({ class: 'invalid-tickets', error: 'ticket 01 depends on itself' })
    expect(steps(id.FIRST_TICKET)).toEqual(['design', 'report'])
  })

  it('stops retrying on its own once maxCrashes is spent, then follows the failure budget of the tickets step', async () => {
    const mobile = { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph: 'mobile' }] }
    const { runner, calls } = fakeRunner({ tickets: Array(8).fill(mobile) })
    const actor = start({ ...graphs, maxCrashes: 1 }, runner)

    await at(actor, 'BLOCK')

    expect(calls.filter((call) => call.ref.step === 'tickets')).toHaveLength(6)
    expect(actor.getSnapshot().context.steps[StepId.parse('tickets')]?.last).toMatchObject({
      result: 'failed',
      failureClass: 'invalid-tickets',
    })
  })

  it('hands the unknown graph to the tickets step a human retries once its failures are spent', async () => {
    const mobile = { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], graph: 'mobile' }] }
    const { runner, calls } = fakeRunner({ tickets: Array(8).fill(mobile) })
    const actor = start({ ...graphs, maxCrashes: 1 }, runner)
    await at(actor, 'BLOCK')

    actor.send({ type: 'retry' })
    await until(() => calls.filter((call) => call.ref.step === 'tickets').length === 7)

    const retried = calls.filter((call) => call.ref.step === 'tickets').at(-1)
    expect(retried?.failures?.[0]).toMatchObject({ class: 'invalid-tickets' })
    expect(retried?.failures?.[0]?.error).toContain('the declared graphs are "backend", "frontend"')
  })
})

describe('model tiers', () => {
  it('puts the tier of a step on its request, and none when the step names none', async () => {
    const pipeline = aPipeline({
      upstream: {
        start: 'research',
        steps: {
          research: { prompt: 'research', model: 'fast', onPass: 'spec' },
          spec: { prompt: 'spec', model: 'balanced', onPass: 'plan' },
          plan: { prompt: 'plan', onPass: 'tickets' },
          tickets: { prompt: 'tickets', onPass: 'DELIVER' },
        },
      },
      delivery: {
        graphs: {
          ticket: {
            steps: {
              implement: { prompt: 'implement', model: 'deep', onPass: 'validate' },
              validate: { prompt: 'validate', onPass: 'report', onFail: 'implement' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const { runner, calls } = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }] })
    const actor = start(pipeline, runner)
    await waitFor(actor, (snapshot) => snapshot.status === 'done', { timeout: 2000 })

    const tiers = Object.fromEntries(calls.map((call) => [call.ref.step, call.tier]))
    expect(tiers).toMatchObject({ research: 'fast', spec: 'balanced', implement: 'deep' })
    for (const step of ['plan', 'tickets', 'validate']) {
      expect(calls.find((call) => call.ref.step === step)).not.toHaveProperty('tier')
    }
  })
})

describe('the session of a step', () => {
  const session = {
    usage: { durationMs: 1200, inputTokens: 10 },
    model: 'claude-opus-5-5',
    tier: 'deep',
    effort: 'high',
  } as const
  const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })

  it('is written on the result line of the step that ran it', async () => {
    const records = fakeRecords()
    const runner: StepRunner = {
      run: async (request) => ({
        outcome: anOutcome(request.ref.step === 'tickets' ? TWO_TICKETS.tickets[0] : undefined),
        ...(request.ref.step === 'plan' && { session }),
      }),
    }
    const run = await startRecorded(pipeline, { runner, records })
    await at(run.machine, 'delivering')
    await run.settled()

    const results = records.lines('feature').filter((line) => line.kind === 'result')
    expect(results.find((line) => line.step === 'plan')).toMatchObject(session)
    expect(results.find((line) => line.step === 'tickets')).not.toHaveProperty('usage')
  })

  it('is written on the crash line of a step whose runner throws a StepCrash', async () => {
    const records = fakeRecords()
    const runner: StepRunner = {
      run: async () => {
        throw new StepCrash('the session wrote nothing for 15m', session)
      },
    }
    const run = await startRecorded(pipeline, { runner, records })
    await until(() => records.lines('feature').some((line) => line.kind === 'crash'))
    await run.settled()
    run.machine.stop()

    expect(records.lines('feature').find((line) => line.kind === 'crash')).toMatchObject({
      step: 'plan',
      error: 'the session wrote nothing for 15m',
      ...session,
    })
  })

  it('leaves a crash line without a session when the runner throws a plain error', async () => {
    const records = fakeRecords()
    const runner: StepRunner = {
      run: async () => {
        throw new Error('ssh: handshake failed')
      },
    }
    const run = await startRecorded(pipeline, { runner, records })
    await until(() => records.lines('feature').some((line) => line.kind === 'crash'))
    await run.settled()
    run.machine.stop()

    const crash = records.lines('feature').find((line) => line.kind === 'crash')
    expect(crash).toMatchObject({ error: 'ssh: handshake failed' })
    expect(crash).not.toHaveProperty('usage')
  })
})
