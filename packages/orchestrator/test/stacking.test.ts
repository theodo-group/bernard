import { ActorId } from '@bernard/contracts/actor-id'
import { branchNamingOf, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { TicketId } from '@bernard/contracts/ids'
import { fakeRunner, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import { at, start, TWO_TICKETS, ticketAt } from './helpers.ts'

describe('stacking', () => {
  const noMerge = {
    upstream: aLinearUpstream('plan'),
    delivery: {
      graphs: {
        ticket: {
          steps: { implement: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
        },
      },
    },
  }
  const tickets = (...list: [string, string[]][]) => ({
    tickets: [
      {
        tickets: list.map(([id, dependsOn]) => ({
          id: TicketId.parse(id),
          dependsOn: dependsOn.map((dep) => TicketId.parse(dep)),
        })),
      },
    ],
  })

  const reviewed = aPipeline({ upstream: aLinearUpstream('plan') })
  const baseOf = (calls: StepRequest[], ticket: TicketId) =>
    new Set(calls.filter((call) => call.ref.actorId.ticket === ticket).map((call) => call.baseBranch))

  it("names the feature's branch with the slug its first step returns", async () => {
    const { runner, calls } = fakeRunner({ plan: [{ slug: 'pay-invoices' }], ...tickets(['01', []]) })
    const actor = start(reviewed, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.map((call) => [call.ref.step, call.branch, call.baseBranch])).toEqual([
      ['plan', 'feat/invoices', 'main'],
      ['tickets', 'feat/invoices-pay-invoices', 'main'],
      ...calls.slice(2).map((call) => [call.ref.step, 'ticket/invoices-01', 'feat/invoices-pay-invoices']),
    ])
  })

  it('names the branches of every request with the templates of the config, the feature’s unnamed until its slug', async () => {
    const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' })
    const { runner, calls } = fakeRunner({ plan: [{ slug: 'pay-invoices' }], ...tickets(['01', []]) })
    const actor = createActor(createFeatureMachine(reviewed, { runner }), {
      input: { actorId: new ActorId(id.FEATURE), pipeline: reviewed, naming },
    }).start()
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(calls.map((call) => [call.ref.step, call.branch, call.baseBranch])).toEqual([
      ['plan', 'feature/invoices', 'main'],
      ['tickets', 'feature/invoices_pay-invoices', 'main'],
      ...calls.slice(2).map((call) => [call.ref.step, 'feat/invoices.01', 'feature/invoices_pay-invoices']),
    ])
    expect(new Set(calls.filter((call) => call.ref.actorId.ticket === '01').map((call) => call.featureBranch))).toEqual(
      new Set(['feature/invoices_pay-invoices']),
    )
  })

  it('base branch: a feature step starts from its pipeline’s base branch, and a ticket’s request targets it as its feature base', async () => {
    const onDevelop = aPipeline({
      baseBranch: 'develop',
      upstream: aLinearUpstream('plan'),
    })
    const { runner, calls } = fakeRunner(tickets(['01', []]))
    const actor = start(onDevelop, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    const feature = calls.filter((call) => call.ref.actorId.ticket === undefined)
    expect(feature.map((call) => call.baseBranch)).toEqual(['develop', 'develop'])
    expect(feature.map((call) => call.featureBase)).toEqual([undefined, undefined])
    const ticket = calls.filter((call) => call.ref.actorId.ticket === '01')
    expect(baseOf(calls, id.FIRST_TICKET)).toEqual(new Set(['feat/invoices']))
    expect(new Set(ticket.map((call) => call.featureBase))).toEqual(new Set(['develop']))
  })

  it.each([
    ['main', undefined],
    ['develop', 'develop'],
  ])(
    'per-ticket: an unstacked ticket targets the base branch %s, and so does its dependent once the blocker merged',
    async (expected, baseBranch) => {
      const perTicket = aPipeline({
        ...(baseBranch !== undefined && { baseBranch }),
        upstream: aLinearUpstream('plan'),
        delivery: { pullRequests: 'per-ticket' },
      })
      const { runner, calls } = fakeRunner({
        plan: [{ slug: 'pay-invoices' }],
        ...tickets(['01', []], ['02', ['01']]),
      })
      const actor = start(perTicket, runner)
      await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
      expect(baseOf(calls, id.FIRST_TICKET)).toEqual(new Set([expected]))
      actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })
      await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
      expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set([expected]))
    },
  )

  it('per-ticket: a dependent of a ticket approved without merging stacks on its branch', async () => {
    const perTicket = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: { pullRequests: 'per-ticket' },
    })
    const { runner, calls } = fakeRunner({
      plan: [{ slug: 'pay-invoices' }],
      ...tickets(['01', []], ['02', ['01']]),
    })
    const actor = start(perTicket, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.FIRST_TICKET)).toEqual(new Set(['main']))
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['ticket/invoices-01']))
  })

  it("names the feature's branch with the slug of a passed result only", async () => {
    const { runner, calls } = fakeRunner({
      plan: [{ result: 'blocked', slug: 'first-guess' }, { slug: 'second-guess' }],
      ...tickets(['01', []]),
    })
    const actor = start(reviewed, runner)
    await at(actor, 'plan.blocked')
    actor.send({ type: 'retry' })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.FIRST_TICKET)).toEqual(new Set(['feat/invoices-second-guess']))
  })

  it("keeps the feature's branch unnamed when no step returns a slug", async () => {
    const { runner, calls } = fakeRunner(tickets(['01', []]))
    const actor = start(reviewed, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.FIRST_TICKET)).toEqual(new Set(['feat/invoices']))
  })

  it('branches the dependents of a ticket the team merged off the feature branch', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const actor = start(reviewed, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['feat/invoices']))
    actor.send({ type: 'ticket', ticket: id.SECOND_TICKET, event: { type: 'pr.merged' } })
    const done = await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(done.context.merged).toEqual(['01', '02'])
  })

  it('stacks the dependents of a ticket the team approved without merging on its branch', async () => {
    const { runner, calls } = fakeRunner(TWO_TICKETS)
    const actor = start(reviewed, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['ticket/invoices-01']))
  })

  it('stacks a ticket on its unmerged dependency when its other dependency is merged', async () => {
    const { runner, calls } = fakeRunner(tickets(['01', []], ['02', []], ['03', ['01', '02']]))
    const actor = start(reviewed, runner)
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })
    actor.send({ type: 'ticket', ticket: id.SECOND_TICKET, event: { type: 'gate.approved' } })
    await ticketAt(actor, { ticket: id.THIRD_TICKET, path: 'human-review' })
    expect(baseOf(calls, id.THIRD_TICKET)).toEqual(new Set(['ticket/invoices-02']))
    expect(actor.getSnapshot().context.error).toBeUndefined()
  })

  it('stacks a ticket on the branch of its done but unmerged dependency', async () => {
    const { runner, calls } = fakeRunner(tickets(['01', []], ['02', ['01']]))
    const actor = start(aPipeline(noMerge), runner)
    const done = await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(done.context).toMatchObject({ done: ['01', '02'], merged: [] })
    expect(
      calls
        .filter((call) => call.ref.actorId.ticket !== undefined && call.ref.step === 'implement')
        .map(({ ref, baseBranch }) => [ref.actorId.ticket, baseBranch]),
    ).toEqual([
      ['01', 'feat/invoices'],
      ['02', 'ticket/invoices-01'],
    ])
  })

  it('blocks a ticket with more than one unmerged dependency', async () => {
    const { runner, calls } = fakeRunner(tickets(['01', []], ['02', []], ['03', ['01', '02']]))
    const actor = start(aPipeline(noMerge), runner)
    const stuck = await waitFor(actor, (s) => s.context.done.length === 2, { timeout: 2000 })
    expect(stuck.context.error).toBe(
      'ticket 03 depends on 01, 02, done but not merged: a ticket can stack on one unmerged ticket only',
    )
    expect(stuck.context.started).toEqual(['01', '02'])
    expect(calls.some((call) => call.ref.actorId.ticket === '03')).toBe(false)
  })
})

describe('tickets that end on merge', () => {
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
  const graphed = (...list: [string, string, string[]][]) => ({
    tickets: [
      {
        tickets: list.map(([id, graph, dependsOn]) => ({
          id: TicketId.parse(id),
          graph,
          dependsOn: dependsOn.map((dep) => TicketId.parse(dep)),
        })),
      },
    ],
  })
  const baseOf = (calls: StepRequest[], ticket: TicketId) =>
    new Set(calls.filter((call) => call.ref.actorId.ticket === ticket).map((call) => call.baseBranch))
  const run = (given: Record<string, Scripted[]>) => {
    const { runner, calls } = fakeRunner(given)
    const actor = createActor(createFeatureMachine(pipeline, { runner }), {
      input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline, trackerKey: 'DATA-1' },
    }).start()
    return { actor, calls }
  }

  it('gives a ticket that merges itself the feature branch to land on, and its feature tracker key', async () => {
    const { actor, calls } = run({ plan: [{ slug: 'pay-invoices' }], ...graphed(['01', 'storage', []]) })
    await waitFor(actor, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    expect(actor.getSnapshot().status).not.toBe('done')
    actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })
    const [prepare] = calls.filter((call) => call.ref.step === 'merge--prepare')
    expect(prepare).toMatchObject({
      featureBranch: 'feat/invoices-pay-invoices',
      featureTrackerKey: 'DATA-1',
      baseBranch: 'feat/invoices-pay-invoices',
    })
  })

  it('per-ticket: lands on the base branch, and its dependent starts from it and never stacks', async () => {
    const perTicket = aPipeline({
      ...pipeline,
      delivery: { ...pipeline.delivery, pullRequests: 'per-ticket' },
    })
    const { runner, calls } = fakeRunner({
      plan: [{ slug: 'pay-invoices' }],
      ...graphed(['01', 'storage', []], ['02', 'api', ['01']]),
    })
    const actor = createActor(createFeatureMachine(perTicket, { runner }), {
      input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline: perTicket },
    }).start()
    await waitFor(actor, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    expect(calls.find((call) => call.ref.step === 'merge--prepare')).toMatchObject({
      baseBranch: 'main',
      perTicket: true,
    })
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['main']))
  })

  it('counts its DONE as merged, so a dependent starts from the feature branch and never stacks', async () => {
    const { actor, calls } = run({
      plan: [{ slug: 'pay-invoices' }],
      ...graphed(['01', 'storage', []], ['02', 'api', ['01']]),
    })
    await waitFor(actor, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    // The landing has not run: the dependent waits for the feature's branch to hold the ticket's commits.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls.some((call) => call.ref.actorId.ticket === '02')).toBe(false)
    actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    expect(actor.getSnapshot().context.merged).toEqual(['01'])
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['feat/invoices-pay-invoices']))
    expect(calls.find((call) => call.ref.step === 'merge--prepare')).not.toHaveProperty('perTicket')
  })

  it('starts a ticket that depends on two tickets that merge themselves once both landed, from the feature branch', async () => {
    const third = TicketId.parse('03')
    const { actor, calls } = run({
      plan: [{ slug: 'pay-invoices' }],
      ...graphed(['01', 'storage', []], ['02', 'storage', []], ['03', 'storage', ['01', '02']]),
    })
    await waitFor(actor, (s) => s.context.done.includes(id.FIRST_TICKET) && s.context.done.includes(id.SECOND_TICKET), {
      timeout: 2000,
    })
    actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls.some((call) => call.ref.actorId.ticket === third)).toBe(false)
    actor.send({ type: 'ticket.landed', ticket: id.SECOND_TICKET })
    await waitFor(actor, (s) => s.context.done.includes(third), { timeout: 2000 })
    expect(actor.getSnapshot().context.error).toBeUndefined()
    expect(baseOf(calls, third)).toEqual(new Set(['feat/invoices-pay-invoices']))
  })

  it('leaves a ticket with a gate as it is: no merge, and its dependent stacks on its branch', async () => {
    const { actor, calls } = run({
      plan: [{ slug: 'pay-invoices' }],
      ...graphed(['01', 'api', []], ['02', 'api', ['01']]),
    })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    await ticketAt(actor, { ticket: id.SECOND_TICKET, path: 'human-review' })
    const [implement] = calls.filter((call) => call.ref.step === 'implement')
    expect(implement?.featureBranch).toBe('feat/invoices-pay-invoices')
    expect(baseOf(calls, id.SECOND_TICKET)).toEqual(new Set(['ticket/invoices-01']))
  })

  it('refuses a ticket that merges itself and depends on a ticket done but not merged', async () => {
    const { actor, calls } = run({
      plan: [{ slug: 'pay-invoices' }],
      ...graphed(['01', 'api', []], ['02', 'storage', ['01']]),
    })
    await ticketAt(actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    actor.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } })
    const stuck = await waitFor(actor, (s) => s.context.error !== undefined, { timeout: 2000 })
    expect(stuck.context.error).toBe('ticket 02 ends on merge, so it cannot depend on 01, done but not merged')
    expect(calls.some((call) => call.ref.actorId.ticket === '02')).toBe(false)
  })
})
