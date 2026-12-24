import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { fakeRunner, pendingRunner } from '@bernard/testing/doubles'
import { aPipeline, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { activePaths, isAt } from '#orchestrator/status/status.ts'
import { at, oneTicket, settle, start, until } from './helpers.ts'

const upstreamOf = (steps: Record<string, unknown>, first = 'spec') =>
  aPipeline({ upstream: { start: first, steps: { ...steps, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } } })

describe('an upstream graph in the feature machine', () => {
  it('leaves the steps flat, each its own state of the feature, and tickets then tracking', async () => {
    const { runner, calls } = fakeRunner(oneTicket)
    const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)
    const visited: (string | undefined)[] = []
    actor.subscribe(({ value }) => visited.push(activePaths(value)[0]?.split('.')[0]))

    await at(actor, 'spec-review')
    expect(actor.getSnapshot().value).toEqual('spec-review')
    actor.send({ type: 'gate.approved' })
    await at(actor, 'plan.with-human')
    expect(actor.getSnapshot().value).toEqual({ plan: 'with-human' })
    actor.send({ type: 'step.completed', outcome: anOutcome() })
    await at(actor, 'delivering')

    expect([...new Set(visited)].slice(-3)).toEqual(['tickets', 'tracking', 'delivering'])
    expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
      'research',
      'spec',
      'tickets',
    ])
  })

  describe('a gate', () => {
    const reviewed = upstreamOf({
      spec: { prompt: 'spec', onPass: 'spec-review' },
      'spec-review': { gate: true, onPass: 'tickets', onChanges: 'spec' },
    })

    it('sends a change request back to the step its onChanges names, with the feedback', async () => {
      const { runner, calls } = fakeRunner(oneTicket)
      const actor = start(reviewed, runner)
      await at(actor, 'spec-review')

      actor.send({ type: 'gate.changesRequested', feedback: 'Split the second use case.' })
      await waitFor(
        actor,
        (s) => isAt(s, 'spec-review') && calls.filter((call) => call.ref.step === 'spec').length === 2,
      )
      expect(calls.filter((call) => call.ref.step === 'spec').at(-1)).toMatchObject({
        feedback: 'Split the second use case.',
      })
    })

    it('passes on an approval', async () => {
      const { runner, calls } = fakeRunner(oneTicket)
      const actor = start(reviewed, runner)
      await at(actor, 'spec-review')

      actor.send({ type: 'gate.approved' })
      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.step === 'spec')).toHaveLength(1)
    })

    it('passes on a merge, and records no merge of the feature', async () => {
      const actor = start(reviewed, fakeRunner(oneTicket).runner)
      await at(actor, 'spec-review')

      actor.send({ type: 'pr.merged' })
      await at(actor, 'delivering')
      expect(actor.getSnapshot().context.merged).toEqual([])
    })

    it('refuses a change request when it declares no onChanges', async () => {
      const unreviewed = upstreamOf({
        spec: { prompt: 'spec', onPass: 'spec-review' },
        'spec-review': { gate: true, onPass: 'tickets' },
      })
      const actor = start(unreviewed, fakeRunner(oneTicket).runner)
      await at(actor, 'spec-review')

      const snapshot = actor.getSnapshot()
      expect(snapshot.can({ type: 'gate.changesRequested', feedback: 'no' })).toBe(false)
      expect(snapshot.can({ type: 'gate.approved' })).toBe(true)
      actor.send({ type: 'gate.changesRequested', feedback: 'no' })
      expect(isAt(actor.getSnapshot(), 'spec-review')).toBe(true)
    })
  })

  describe('an interactive step', () => {
    const planned = upstreamOf({
      spec: { interactive: true, prompt: 'Plan the feature.', description: 'Plans the feature.', onPass: 'tickets' },
    })

    it('waits for the human, then takes its onPass with no approval between', async () => {
      const { runner, calls } = fakeRunner(oneTicket)
      const actor = start(planned, runner)
      await at(actor, 'spec.with-human')
      expect(calls).toEqual([])
      expect(actor.getSnapshot().can({ type: 'gate.approved' })).toBe(false)

      actor.send({ type: 'step.completed', outcome: anOutcome() })
      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'tickets',
      ])
      expect(actor.getSnapshot().context.history.filter((attempt) => attempt.step === 'spec')).toHaveLength(1)
    })

    it('goes on to the step its onPass names, a gate included', async () => {
      const gated = upstreamOf({
        spec: {
          interactive: true,
          prompt: 'Plan the feature.',
          description: 'Plans the feature.',
          onPass: 'spec-review',
        },
        'spec-review': { gate: true, onPass: 'tickets' },
      })
      const actor = start(gated, fakeRunner(oneTicket).runner)
      await at(actor, 'spec.with-human')

      actor.send({ type: 'step.completed', outcome: anOutcome() })
      await at(actor, 'spec-review')
    })
  })

  describe('a step that routes to BLOCK', () => {
    const parking = upstreamOf({
      spec: { prompt: 'spec', onPass: 'tickets', onFail: 'spec', maxFailures: 0, onExhausted: 'BLOCK' },
    })

    it('parks the feature, and a retry runs the step again', async () => {
      const { runner, calls } = fakeRunner({ spec: [{ result: 'failed', error: 'broke' }], ...oneTicket })
      const actor = start(parking, runner)

      const parked = await at(actor, 'BLOCK')
      expect(parked.context.exhausted).toEqual(['spec'])
      actor.send({ type: 'retry' })
      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.step === 'spec').map((call) => call.ref.attempt)).toEqual([1, 2])
    })
  })

  describe('failures', () => {
    it('sends a failed step to the step its onFail names, and on from there', async () => {
      const upstream = upstreamOf({
        spec: { prompt: 'spec', onPass: 'tickets', onFail: 'repair' },
        repair: { prompt: 'repair', onPass: 'spec' },
      })
      const { runner, calls } = fakeRunner({ spec: [{ result: 'failed', error: 'broke' }], ...oneTicket })
      const actor = start(upstream, runner)

      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'spec',
        'repair',
        'spec',
        'tickets',
      ])
    })

    it('routes a failure class apart from the default route', async () => {
      const upstream = upstreamOf({
        spec: { prompt: 'spec', onPass: 'tickets', onFail: { flaky: 'repair' } },
        repair: { prompt: 'repair', onPass: 'spec' },
      })
      const { runner, calls } = fakeRunner({
        spec: [
          { result: 'failed', failureClass: 'flaky' },
          { result: 'failed', failureClass: 'other' },
        ],
        ...oneTicket,
      })
      const actor = start(upstream, runner)

      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'spec',
        'repair',
        'spec',
        'spec',
        'tickets',
      ])
    })

    it('runs the step again against the budget of the graph, then follows onExhausted', async () => {
      const upstream = upstreamOf({
        spec: { prompt: 'spec', onPass: 'tickets', onExhausted: 'salvage' },
        salvage: { prompt: 'salvage', onPass: 'tickets' },
      })
      const failed = { result: 'failed', error: 'broke' } as const
      const { runner, calls } = fakeRunner({ spec: [failed, failed, failed], ...oneTicket })
      const actor = start(upstream, runner)

      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'spec',
        'spec',
        'spec',
        'salvage',
        'tickets',
      ])
      expect(actor.getSnapshot().context.exhausted).toEqual(['spec'])
    })

    it('takes the failure budget of a step over the one of the graph', async () => {
      const upstream = aPipeline({
        upstream: {
          start: 'spec',
          maxFailures: 1,
          steps: {
            spec: { prompt: 'spec', onPass: 'tickets', maxFailures: 3 },
            tickets: { prompt: 'tickets', onPass: 'DELIVER' },
          },
        },
      })
      const failed = { result: 'failed', error: 'broke' } as const
      const { runner, calls } = fakeRunner({ spec: [failed, failed, failed, failed] })
      const actor = start(upstream, runner)

      await at(actor, 'BLOCK')
      expect(calls.filter((call) => call.ref.step === 'spec')).toHaveLength(4)
    })
  })

  describe('the tickets step', () => {
    const invalid = { tickets: [{ id: id.FIRST_TICKET, dependsOn: [id.FIRST_TICKET] }] }

    it('routes its invalid-tickets failure by onFail, when the step has no rerun left', async () => {
      const upstream = aPipeline({
        maxCrashes: 0,
        upstream: {
          start: 'tickets',
          steps: {
            tickets: { prompt: 'tickets', onPass: 'DELIVER', onFail: { 'invalid-tickets': 'rework' } },
            rework: { prompt: 'rework', onPass: 'tickets' },
          },
        },
      })
      const { runner, calls } = fakeRunner({ tickets: [invalid, ...oneTicket.tickets] })
      const actor = start(upstream, runner)

      await at(actor, 'delivering')
      expect(calls.filter((call) => call.ref.actorId.ticket === undefined).map((call) => call.ref.step)).toEqual([
        'tickets',
        'rework',
        'tickets',
      ])
      const reworked = calls.find((call) => call.ref.step === 'rework')
      expect(reworked?.failures?.[0]).toMatchObject({ class: 'invalid-tickets', error: 'ticket 01 depends on itself' })
      expect(actor.getSnapshot().context.tickets.map((ticket) => ticket.id)).toEqual([id.FIRST_TICKET])
    })

    it('records the tickets it returns only when it passes with valid ones', async () => {
      const refused = { tickets: [{ id: id.SECOND_TICKET, dependsOn: [id.SECOND_TICKET] }] }
      const { runner } = fakeRunner({ tickets: [refused, ...oneTicket.tickets] })
      const actor = start(aPipeline({ upstream: REVIEWED_UPSTREAM }), runner)
      const recorded: string[] = []
      actor.subscribe(({ context }) => recorded.push(...context.tickets.map((ticket) => ticket.id)))
      await at(actor, 'spec-review')
      actor.send({ type: 'gate.approved' })
      actor.send({ type: 'step.completed', outcome: anOutcome() })

      await at(actor, 'delivering')
      expect([...new Set(recorded)]).toEqual([id.FIRST_TICKET])
      expect(actor.getSnapshot().context.steps[StepId.parse('tickets')]?.last?.result).toBe('passed')
    })
  })

  describe('a parallel step', () => {
    const checked = upstreamOf({
      spec: { prompt: 'spec', onPass: 'checks' },
      checks: { parallel: ['lint', 'audit'], onPass: 'tickets', onFail: 'spec' },
      lint: { prompt: 'lint' },
      audit: { prompt: 'audit' },
    })

    it('runs its lanes at once, and passes once every lane passed', async () => {
      const double = pendingRunner()
      const actor = createActor(createFeatureMachine(checked, { runner: double.runner }), {
        input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline: checked },
      }).start()
      await until(() => double.started('spec') === 1)
      double.pass('spec')
      await until(() => double.started('lint') === 1 && double.started('audit') === 1)
      expect(isAt(actor.getSnapshot(), 'checks')).toBe(true)

      double.pass('lint')
      await settle()
      expect(isAt(actor.getSnapshot(), 'checks')).toBe(true)
      expect(double.started('tickets')).toBe(0)
      double.pass('audit')
      await until(() => double.started('tickets') === 1)
    })

    it('routes the first failed lane through the onFail of the step, once the other lane ended', async () => {
      const double = pendingRunner()
      const actor = createActor(createFeatureMachine(checked, { runner: double.runner }), {
        input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline: checked },
      }).start()
      await until(() => double.started('spec') === 1)
      double.pass('spec')
      await until(() => double.started('lint') === 1 && double.started('audit') === 1)

      double.fail('lint')
      await settle()
      expect(isAt(actor.getSnapshot(), 'checks')).toBe(true)
      expect(double.started('spec')).toBe(1)
      double.pass('audit')
      await until(() => double.started('spec') === 2)
      expect(isAt(actor.getSnapshot(), 'spec')).toBe(true)
    })
  })
})
