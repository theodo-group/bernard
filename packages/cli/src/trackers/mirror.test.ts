import { ActorRef } from '@bernard/contracts/actor-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import type { Tracker, TrackerEvent } from '@bernard/contracts/tracker'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { resumeFeature, startFeature } from '@bernard/orchestrator/record/record'
import { ticketsOf } from '@bernard/orchestrator/record/records'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { type FeatureView, featureView } from '@bernard/orchestrator/status/status'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import { trackerMirror } from './mirror.ts'

const STATUSES: Partial<Record<TrackerEvent, string>> = { started: 'In Progress', inReview: 'In Review', done: 'Done' }

/** A tracker that keeps the moves it is asked for, and fails those of the keys in `failing`. */
function fakeTracker(failing: string[] = []) {
  const moves: string[] = []
  const tracker: Tracker = {
    keyOf: (value) => value,
    featureOf: (key) => key.toLowerCase(),
    read: () => Promise.reject(new Error('not used here')),
    exists: async () => true,
    checkStatuses: async () => {},
    open: () => Promise.reject(new Error('not used here')),
    create: () => Promise.reject(new Error('not used here')),
    link: () => Promise.reject(new Error('not used here')),
    move: async (key, event) => {
      if (failing.includes(key)) {
        throw new Error(`${key} is locked`)
      }
      const status = STATUSES[event]
      if (status === undefined) {
        return undefined
      }
      moves.push(`${key} → ${status}`)
      return status
    },
  }
  return { tracker, moves }
}

const running: ActorView = { state: 'running', step: id.defaultStep('implement'), attempt: 1, crashes: 0 }
const atGate: ActorView = {
  state: 'waiting',
  step: id.defaultStep('human-review'),
  on: 'human',
  accepts: ['gate.approved'],
}
const onRetry: ActorView = { state: 'waiting', step: id.defaultStep('validate'), on: 'retry' }
const live = { replaying: false }
const view = (upstream: ActorView, ...tickets: FeatureView['tickets']): FeatureView => ({
  feature: FeatureName.parse('data-12'),
  trackerKey: 'DATA-12',
  upstream,
  tickets,
})

describe('the tracker mirror', () => {
  it('moves each issue as the run goes on, once per change, skipping unmapped events and keyless tickets', async () => {
    const { tracker, moves } = fakeTracker()
    const reported: unknown[] = []
    const mirror = trackerMirror(tracker, { report: (move) => reported.push(move) })
    const ticket = (actor: ActorView) => [
      { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...actor },
      { ticket: id.SECOND_TICKET, ...running },
    ]
    mirror.update(view(running), live)
    mirror.update(view(running), live)
    mirror.update(view({ state: 'done' }, ...ticket(running)), live)
    mirror.update(view({ state: 'done' }, ...ticket(onRetry)), live)
    mirror.update(view({ state: 'done' }, ...ticket(atGate)), live)
    mirror.update(
      view(
        { state: 'done' },
        { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', state: 'done' },
        { ticket: id.SECOND_TICKET, state: 'done' },
      ),
      live,
    )
    await mirror.settled()
    // Each issue's moves are in order. `blocked` is not mapped: DATA-14 stays in progress until it waits at the gate.
    expect(moves.filter((move) => move.startsWith('DATA-12'))).toEqual(['DATA-12 → In Progress', 'DATA-12 → Done'])
    expect(moves.filter((move) => move.startsWith('DATA-14'))).toEqual([
      'DATA-14 → In Progress',
      'DATA-14 → In Review',
      'DATA-14 → Done',
    ])
    expect(reported).toContainEqual({ trackerKey: 'DATA-14', event: 'inReview', status: 'In Review' })
  })

  it('records an event the adapter maps to nothing as handled, reports nothing and does not ask for it again', async () => {
    const { tracker } = fakeTracker()
    const asked: string[] = []
    const reported: unknown[] = []
    const mirror = trackerMirror(
      { ...tracker, move: async (key, event) => void asked.push(`${key} ${event}`) },
      { report: (entry) => void reported.push(entry) },
    )
    mirror.update(view(atGate), live)
    mirror.update(view(atGate), live)
    await mirror.settled()
    expect(asked).toEqual(['DATA-12 inReview'])
    expect(reported).toEqual([])
  })

  it("makes one issue's moves one at a time: a move starts once the one before it has settled", async () => {
    const started: string[] = []
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const tracker: Tracker = {
      ...fakeTracker().tracker,
      // The first move takes several round trips: it settles only once the test releases it.
      move: async (key, event) => {
        started.push(`${key} → ${event}`)
        if (event === 'started') {
          await held
        }
        return event
      },
    }
    const mirror = trackerMirror(tracker, { report: () => {} })
    const { trackerKey: _, ...keyless } = view(running)
    mirror.update({ ...keyless, tickets: [{ ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...running }] }, live)
    mirror.update({ ...keyless, tickets: [{ ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...atGate }] }, live)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(started).toEqual(['DATA-14 → started'])
    release()
    await mirror.settled()
    expect(started).toEqual(['DATA-14 → started', 'DATA-14 → inReview'])
  })

  it('reports a failed move and goes on, without trying it again until the event changes', async () => {
    const locked = ['DATA-12']
    const { tracker, moves } = fakeTracker(locked)
    const reported: unknown[] = []
    const mirror = trackerMirror(tracker, { report: (move) => reported.push(move) })
    const ticket = { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...running }
    mirror.update(view(running, ticket), live)
    await mirror.settled()
    // Unlocked, the issue would take the move: an unchanged event does not try it again.
    locked.length = 0
    mirror.update(view(running, ticket), live)
    await mirror.settled()
    expect(moves).toEqual(['DATA-14 → In Progress'])
    mirror.update(view({ state: 'done' }, { ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', state: 'done' }), live)
    await mirror.settled()
    expect(moves).toEqual(['DATA-14 → In Progress', 'DATA-12 → Done', 'DATA-14 → Done'])
    expect(reported).toEqual([
      { trackerKey: 'DATA-12', event: 'started', error: 'DATA-12 is locked' },
      { trackerKey: 'DATA-14', event: 'started', status: 'In Progress' },
      { trackerKey: 'DATA-12', event: 'done', status: 'Done' },
      { trackerKey: 'DATA-14', event: 'done', status: 'Done' },
    ])
  })

  it('moves nothing while records replay, then each issue once, to where the records leave it', async () => {
    const { tracker, moves } = fakeTracker()
    const mirror = trackerMirror(tracker, { report: () => {} })
    const keyed = (actor: ActorView) => ({ ticket: id.FIRST_TICKET, trackerKey: 'DATA-14', ...actor })
    mirror.update(view(running), { replaying: true })
    mirror.update(view({ state: 'done' }, keyed(running)), { replaying: true })
    mirror.update(view({ state: 'done' }, keyed(atGate)), { replaying: false })
    await mirror.settled()
    expect(moves).toEqual(['DATA-12 → In Progress', 'DATA-14 → In Review'])
  })

  it('moves the feature issue to done when its upstream ends it with no ticket', async () => {
    const pipeline = PipelineSchema.parse({
      upstream: {
        start: 'audit',
        steps: {
          audit: { prompt: 'Do the step.', onPass: 'report' },
          report: { prompt: 'Do the step.', onPass: 'DONE' },
        },
      },
    })
    const run = await startFeature({
      name: 'audit',
      feature: FeatureName.parse('data-12'),
      naming: DEFAULT_BRANCH_NAMING,
      pipeline,
      trackerKey: 'DATA-12',
      input: '# Audit the invoices',
      runner: { run: async () => ({ outcome: { result: 'passed', decisions: [] } }) },
      append: async () => {},
    })
    const { tracker, moves } = fakeTracker()
    const mirror = trackerMirror(tracker, { report: () => {} })
    run.actor.start()
    await waitFor(run.actor, (s) => s.status === 'done', { timeout: 2000 })
    mirror.follow(FeatureName.parse('data-12'), run)
    await mirror.settled()
    run.actor.stop()
    expect(featureView(FeatureName.parse('data-12'), run.actor.getSnapshot()).tickets).toEqual([])
    expect(moves).toEqual(['DATA-12 → Done'])
  })

  it('moves each issue once, to where the records leave it, when a run resumes', async () => {
    // A first run delivers ticket 01 to its gate, then stops.
    const files = new Map<string, RecordLine[]>()
    const pipeline = PipelineSchema.parse({
      upstream: {
        start: 'plan',
        steps: {
          plan: { prompt: 'Do the step.', onPass: 'tickets' },
          tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
        },
      },
      delivery: {
        graphs: {
          ticket: {
            start: 'ready-for-review',
            steps: {
              'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'human-review' } },
              'human-review': { gate: true, onPass: 'merge' },
              merge: { segment: 'merge', exits: { merged: 'DONE' } },
            },
          },
        },
      },
    })
    const outcomes: Record<string, object> = {
      tickets: { tickets: [{ id: id.FIRST_TICKET, dependsOn: [], trackerKey: 'DATA-14' }] },
    }
    const run = await startFeature({
      name: 'default',
      feature: FeatureName.parse('data-12'),
      naming: DEFAULT_BRANCH_NAMING,
      pipeline,
      trackerKey: 'DATA-12',
      input: '# Export invoices',
      runner: {
        run: async (request: StepRequest) => ({
          outcome: { result: 'passed', decisions: [], ...outcomes[request.step] },
        }),
      },
      append: async (owner, line) => {
        const name = ActorRef.of(owner).name
        files.set(name, [...(files.get(name) ?? []), line])
      },
    })
    run.actor.start()
    await waitFor(run.actor, (s) => s.context.started.length === 1, { timeout: 2000 })
    const atItsGate = () => {
      const [ticket] = featureView(FeatureName.parse('data-12'), run.actor.getSnapshot()).tickets
      return ticket?.state === 'waiting' && ticket.step === 'human-review'
    }
    for (let tries = 0; tries < 100 && !atItsGate(); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(atItsGate()).toBe(true)
    await run.settled()
    run.actor.stop()

    // The resumed run replays its records, then waits at the gate. The mirror follows it between tasks, with the
    // step the run's loop takes at each tick, through the replay and after it.
    const feature = files.get('feature') ?? []
    const records = {
      feature,
      tickets: Object.fromEntries(ticketsOf(feature).map((ticket) => [ticket, files.get(ticket) ?? []])),
    }
    const { tracker, moves } = fakeTracker()
    const mirror = trackerMirror(tracker, { report: () => {} })
    const resumed = resumeFeature({
      feature: FeatureName.parse('data-12'),
      naming: DEFAULT_BRANCH_NAMING,
      records,
      runner: { run: () => new Promise(() => {}) },
      append: async () => {},
    })
    resumed.actor.start()
    for (let tries = 0; tries < 100; tries += 1) {
      mirror.follow(FeatureName.parse('data-12'), resumed)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await mirror.settled()
    resumed.actor.stop()
    expect(moves).toEqual(['DATA-12 → In Progress', 'DATA-14 → In Review'])
  })
})
