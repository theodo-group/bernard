import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { aFeature, aPipeline, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { aBlockedTicket, aRunningTicket } from '@bernard/testing/ticket'
import { describe, expect, it } from 'vitest'
import type { FeatureContext } from '#orchestrator/feature/feature.ts'
import { ticketRequest } from '#orchestrator/step/request.ts'
import type { StepState } from '#orchestrator/step/state.ts'
import type { StepContext } from '#orchestrator/step/step.ts'
import { FeatureView } from './feature-view.ts'
import type { ActorView } from './standing.ts'
import { activePaths, isAt, viewOf } from './status.ts'

describe('the states a machine is in', () => {
  it('lists the active states as dotted paths', () => {
    expect(activePaths({ spec: { generating: 'running' } })).toEqual(['spec.generating.running'])
    expect(activePaths('delivering')).toEqual(['delivering'])
  })

  it('tells whether a machine is at a state or inside it', () => {
    expect(isAt({ value: { spec: 'review' } }, 'spec')).toBe(true)
    expect(isAt({ value: 'delivering' }, 'delivering')).toBe(true)
    expect(isAt({ value: { spec: 'review' } }, 'pr')).toBe(false)
  })
})

const running: ActorView = { state: 'running', step: id.defaultStep('implement'), attempt: 1, crashes: 0 }
const atGate: ActorView = {
  state: 'waiting',
  step: id.defaultStep('human-review'),
  on: 'human',
  accepts: ['gate.approved'],
}
const onAnswers: ActorView = { state: 'waiting', step: id.defaultStep('implement'), on: 'answers', decisions: [] }
const onRetry: ActorView = { state: 'waiting', step: id.defaultStep('validate'), on: 'retry' }

const view = (upstream: ActorView, ...tickets: FeatureView['tickets']) => aFeature({ upstream, tickets })

describe('tracker events', () => {
  it.each([
    { name: 'a running step', ticket: running, event: 'started' },
    {
      name: 'a step left by a stopped run',
      ticket: { state: 'left', step: id.defaultStep('implement'), attempt: 1, crashes: 0 },
      event: 'started',
    },
    { name: 'a gate', ticket: atGate, event: 'inReview' },
    { name: 'decisions to settle', ticket: onAnswers, event: 'blocked' },
    { name: 'a retry', ticket: onRetry, event: 'blocked' },
    { name: 'the end', ticket: { state: 'done' }, event: 'done' },
  ] as const)("puts a ticket at $name's event", ({ ticket, event }) => {
    const events = view(
      { state: 'done' },
      { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...ticket },
    ).trackerEvents()
    expect(events.filter((e) => e.trackerKey === 'DATA-14')).toEqual([{ trackerKey: 'DATA-14', event }])
  })

  it('gives no event to a ticket not started yet', () => {
    const events = view(
      { state: 'done' },
      { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', state: 'not started', after: [id.SECOND_TICKET] },
    ).trackerEvents()
    expect(events.filter((e) => e.trackerKey === 'DATA-14')).toEqual([])
  })

  it('gives no event to a ticket without a key', () => {
    const events = view({ state: 'done' }, aRunningTicket({ ticket: id.SECOND_TICKET })).trackerEvents()
    expect(events).toEqual([{ trackerKey: 'DATA-12', event: 'started' }])
  })

  it.each([
    { name: 'runs a step of its own', upstream: running, event: 'started' },
    { name: 'waits at its own gate', upstream: atGate, event: 'inReview' },
    { name: 'waits on its own decisions', upstream: onAnswers, event: 'blocked' },
  ] as const)('puts the feature’s issue where the feature stands while it $name', ({ upstream, event }) => {
    expect(view(upstream).trackerEvents()).toEqual([{ trackerKey: 'DATA-12', event }])
  })

  it('keeps the feature’s issue started while its tickets are delivered, even when one is parked', () => {
    const events = view(
      { state: 'done' },
      { ticket: id.FIRST_TICKET, state: 'done' },
      aBlockedTicket({ ticket: id.SECOND_TICKET }),
    ).trackerEvents()
    expect(events).toEqual([{ trackerKey: 'DATA-12', event: 'started' }])
  })

  it('puts the feature’s issue at done once every ticket is', () => {
    const events = view(
      { state: 'done' },
      { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', state: 'done' },
      { ticket: id.SECOND_TICKET, state: 'done' },
    ).trackerEvents()
    expect(events).toEqual([
      { trackerKey: 'DATA-12', event: 'done' },
      { trackerKey: 'DATA-14', event: 'done' },
    ])
  })

  it('puts the issue of a feature its upstream ended, with no ticket, at done', () => {
    expect(view({ state: 'done' }).trackerEvents()).toEqual([{ trackerKey: 'DATA-12', event: 'done' }])
  })

  it('keeps the feature’s issue started while its last done ticket lands', () => {
    const landing = aFeature({ delivering: true, tickets: [{ ticket: id.FIRST_TICKET, state: 'done' }] })
    expect(landing.trackerEvents()).toEqual([{ trackerKey: 'DATA-12', event: 'started' }])
  })

  it('gives a feature without a key no event', () => {
    const keyless = aFeature({ trackerKey: undefined, upstream: running })
    expect(keyless.trackerEvents()).toEqual([])
  })
})

describe('the waiting view of a failed step', () => {
  const failedWith = (last: StepState['last']) =>
    viewOf({
      status: 'active',
      value: { implement: 'failed' },
      context: {
        actorId: new ActorId(id.FEATURE),
        naming: DEFAULT_BRANCH_NAMING,
        pipeline: aPipeline(),
        steps: { [StepId.parse('implement')]: { crashes: 0, last } },
        allowed: [],
        decisions: [],
        history: [],
      },
      getMeta: () => ({}),
      can: () => false,
    })

  it('lists the restored paths of a write outside the scope', () => {
    const view = failedWith({
      result: 'failed',
      failureClass: 'out-of-scope-write',
      restored: ['.github/x.yml'],
      decisions: [],
    })

    expect(view).toMatchObject({ on: 'retry', restored: ['.github/x.yml'] })
  })

  it('lists the restored paths of a ticket parked in BLOCK after such a write', () => {
    const view = viewOf({
      status: 'active',
      value: 'BLOCK',
      context: {
        actorId: new ActorId(id.FEATURE),
        naming: DEFAULT_BRANCH_NAMING,
        pipeline: aPipeline(),
        steps: {
          [StepId.parse('implement')]: {
            crashes: 0,
            last: {
              result: 'failed',
              failureClass: 'out-of-scope-write',
              restored: ['.github/x.yml'],
              decisions: [],
            },
          },
        },
        failures: [{ step: { id: StepId.parse('implement'), attempt: 1 } }],
        allowed: [],
        decisions: [],
        history: [],
      },
      getMeta: () => ({}),
      can: () => false,
    })

    expect(view).toMatchObject({ step: 'implement', on: 'retry', restored: ['.github/x.yml'] })
  })

  it('lists no restored path when the orchestrator restored none', () => {
    const view = failedWith({ result: 'failed', failureClass: 'checks-red', decisions: [] })

    expect(view).not.toHaveProperty('restored')
  })
})

describe('the feature at the tracking state', () => {
  it('moves no tracker issue while the feature tracks', () => {
    expect(aFeature({ trackerKey: 'EXP-1', upstream: { state: 'tracking' } }).trackerEvents()).toEqual([])
  })
})

describe('the view of a snapshot', () => {
  const snapshotAt = (value: unknown, context: Partial<StepContext> = {}) => ({
    status: 'active',
    value,
    context: {
      actorId: new ActorId(id.FEATURE),
      naming: DEFAULT_BRANCH_NAMING,
      pipeline: aPipeline(),
      steps: {},
      allowed: [],
      decisions: [],
      history: [],
      ...context,
    },
    getMeta: () => ({}),
    can: () => false,
  })

  it('shows a running step as running, never as left', () => {
    expect(viewOf(snapshotAt({ implement: 'running' }))).toEqual({
      state: 'running',
      step: 'implement',
      attempt: 1,
      crashes: 0,
    })
  })

  it('shows the number the orchestrator gives the next attempt of a step two tickets recorded', () => {
    const implement = id.defaultStep('implement')
    const snapshot = snapshotAt(
      { ticket: { implement: 'running' } },
      {
        actorId: ActorId.forTicket(id.FEATURE, id.SECOND_TICKET),
        history: [
          { step: implement, ticket: id.FIRST_TICKET, attempt: 1, result: 'failed' },
          { step: implement, ticket: id.FIRST_TICKET, attempt: 2, result: 'passed' },
          { step: implement, ticket: id.SECOND_TICKET, attempt: 1, result: 'failed' },
        ],
      },
    )

    expect(viewOf(snapshot)).toMatchObject({ state: 'running', step: 'implement', attempt: 2 })
    expect(viewOf(snapshot)).toMatchObject({ attempt: ticketRequest(snapshot.context, implement).ref.attempt })
  })
})

describe('the view of a ticket not started', () => {
  const [first, second] = [id.FIRST_TICKET, id.SECOND_TICKET]
  const delivering = (context: Pick<FeatureContext, 'merged' | 'landed'>) =>
    FeatureView.of({
      status: 'active',
      value: 'delivering',
      context: {
        actorId: new ActorId(id.FEATURE),
        naming: DEFAULT_BRANCH_NAMING,
        pipeline: aPipeline({ delivery: MERGED_DELIVERY }),
        steps: {},
        allowed: [],
        decisions: [],
        history: [],
        failureCounts: {},
        exhausted: [],
        tickets: [
          { id: first, graph: 'ticket', dependsOn: [] },
          { id: second, graph: 'ticket', dependsOn: [first] },
        ],
        started: [first],
        done: [first],
        ...context,
      },
      getMeta: () => ({}),
      can: () => false,
      children: {},
    }).tickets

  it('waits for a dependency done whose graph ends on merge until it has landed', () => {
    expect(delivering({ merged: [first], landed: [] })).toEqual([
      { ticket: first, state: 'done' },
      { ticket: second, state: 'not started', after: [first] },
    ])
  })

  it('waits for nothing once its dependency has landed', () => {
    expect(delivering({ merged: [first], landed: [first] })).toEqual([
      { ticket: first, state: 'done' },
      { ticket: second, state: 'not started', after: [] },
    ])
  })
})
