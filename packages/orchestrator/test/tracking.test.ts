import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BLOCK } from '@bernard/contracts/step/step'
import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { waitFor } from 'xstate'
import type { TrackLive } from '#orchestrator/ports.ts'
import { observeFeature } from '#orchestrator/record/observe.ts'
import { startFeature } from '#orchestrator/record/record.ts'
import { featureView, trackerEvents } from '#orchestrator/status/status.ts'
import { at, resumed, settle, startRecorded, ticketAt, tickets, until } from './helpers.ts'

const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })
const three = tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, []], [id.THIRD_TICKET, []])

const creating =
  (log: string[] = []): TrackLive =>
  async (missing, { created }) => {
    for (const ticket of missing) {
      log.push(`create ${ticket.id}`)
      await created(ticket.id, `EXP-${Number(ticket.id) + 4}`)
    }
  }

describe('the tracking state', () => {
  it('goes from tickets to delivering with no tracker call when nothing tracks', async () => {
    const records = fakeRecords()
    const { runner, calls } = fakeRunner(three)
    const run = await startRecorded(pipeline, { runner, records })
    await at(run.actor, 'delivering')
    await settle()

    const ticketCalls = calls.filter((call) => call.ref.actorId.ticket !== undefined)
    expect(new Set(ticketCalls.map((call) => call.ref.actorId.ticket))).toEqual(
      new Set([id.FIRST_TICKET, id.SECOND_TICKET, id.THIRD_TICKET]),
    )
    expect(ticketCalls.map((call) => call.trackerKey)).toEqual(ticketCalls.map(() => undefined))
    expect(records.lines('feature').filter((line) => line.kind === 'tracked')).toEqual([])
    run.actor.stop()
  })

  it('puts the keys it returns in the requests of the tickets and in the view’s tracker events', async () => {
    const records = fakeRecords()
    const { runner, calls } = fakeRunner(tickets([id.FIRST_TICKET, []]))
    const run = await startRecorded(pipeline, { runner, records, track: creating() })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'human-review' })

    expect(calls.find((call) => call.ref.actorId.ticket === id.FIRST_TICKET)?.trackerKey).toBe('EXP-5')
    expect(trackerEvents(featureView(id.FEATURE, run.actor.getSnapshot()))).toContainEqual({
      trackerKey: 'EXP-5',
      event: 'inReview',
    })
    run.actor.stop()
  })

  it('keeps the feature’s issue started until its tickets have landed and its downstream has ended', async () => {
    const merging = aPipeline({
      upstream: aLinearUpstream('plan'),
      delivery: {
        graphs: { ticket: { start: 'merge', steps: { merge: { segment: 'merge', exits: { merged: 'DONE' } } } } },
      },
    })
    const { runner } = fakeRunner(tickets([id.FIRST_TICKET, []]))
    const run = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'feature',
      pipeline: merging,
      trackerKey: 'EXP-1',
      runner,
      append: fakeRecords().append,
    })
    const events = () => trackerEvents(featureView(id.FEATURE, run.actor.getSnapshot()))
    run.actor.start()
    await waitFor(run.actor, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
    expect(events()).toEqual([{ trackerKey: 'EXP-1', event: 'started' }])

    run.actor.send({ type: 'ticket.landed', ticket: id.FIRST_TICKET })
    expect(events()).toEqual([{ trackerKey: 'EXP-1', event: 'started' }])

    await waitFor(run.actor, (s) => s.status === 'done', { timeout: 2000 })
    expect(events()).toEqual([{ trackerKey: 'EXP-1', event: 'done' }])
  })

  it('keeps the key a plan names, and creates nothing for that ticket', async () => {
    const records = fakeRecords()
    const log: string[] = []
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
    const run = await startRecorded(pipeline, { runner: fakeRunner(keyed).runner, records, track: creating(log) })
    await at(run.actor, 'delivering')

    expect(log).toEqual(['create 02'])
    expect(run.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['DATA-14', 'EXP-6'])
    run.actor.stop()
  })

  it('appends one tracked line per key, each before the next key is produced', async () => {
    const records = fakeRecords()
    const seen: number[] = []
    const track: TrackLive = async (missing, { created }) => {
      for (const ticket of missing) {
        seen.push(records.lines('feature').filter((line) => line.kind === 'tracked').length)
        await created(ticket.id, `EXP-${Number(ticket.id) + 4}`)
      }
    }
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track })
    await at(run.actor, 'delivering')
    await run.settled()

    expect(seen).toEqual([0, 1, 2])
    expect(records.lines('feature').filter((line) => line.kind === 'tracked')).toMatchObject([
      { ticket: id.FIRST_TICKET, trackerKey: 'EXP-5' },
      { ticket: id.SECOND_TICKET, trackerKey: 'EXP-6' },
      { ticket: id.THIRD_TICKET, trackerKey: 'EXP-7' },
    ])
    run.actor.stop()
  })

  it('passes the tickets with the keys known to the live run, the keyed ones included', async () => {
    const records = fakeRecords()
    const known: (string | undefined)[][] = []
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
    const run = await startRecorded(pipeline, {
      runner: fakeRunner(keyed).runner,
      records,
      track: async (_, { tickets: all }) => {
        known.push(all.map((t) => t.trackerKey))
      },
    })
    await at(run.actor, 'delivering')

    expect(known).toEqual([['DATA-14', undefined]])
    run.actor.stop()
  })

  it('replays the tracked lines of a record: nothing is created, and the keys are in the context', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track: creating() })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()

    const calls: string[][] = []
    const again = resumed(fakeRunner().runner, {
      records,
      track: async (missing) => {
        calls.push(missing.map((t) => t.id))
      },
    })
    await at(again.actor, 'delivering')

    expect(calls).toEqual([])
    expect(again.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
    again.actor.stop()
  })

  it('creates nothing when a record past tracking, written without a tracker, is resumed with one', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()
    await records.append(new ActorId(id.FEATURE), { kind: 'landed', ticket: id.FIRST_TICKET })

    const log: string[] = []
    const again = resumed(fakeRunner().runner, { records, track: creating(log) })
    await at(again.actor, 'delivering')
    await again.settled()

    expect(log).toEqual([])
    expect(records.lines('feature').filter((line) => line.kind === 'tracked')).toEqual([])
    again.actor.stop()
  })

  it('creates nothing when the only progress after the tickets is in a ticket’s record', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'human-review' })
    await run.settled()
    run.actor.stop()
    expect(records.lines('feature').filter((line) => line.kind !== 'start' && line.kind !== 'result')).toEqual([])

    const log: string[] = []
    const again = resumed(fakeRunner().runner, { records, track: creating(log) })
    await at(again.actor, 'delivering')
    await again.settled()

    expect(log).toEqual([])
    again.actor.stop()
  })

  it('creates only the tickets a record cut after two of three lines leaves without a key', async () => {
    const records = fakeRecords()
    const stopped: TrackLive = async (missing, { created }) => {
      for (const ticket of missing.slice(0, 2)) {
        await created(ticket.id, `EXP-${Number(ticket.id) + 4}`)
      }
      await new Promise(() => {})
    }
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track: stopped })
    await until(() => records.lines('feature').filter((line) => line.kind === 'tracked').length === 2)
    await run.settled()
    run.actor.stop()

    const calls: string[][] = []
    const recordedOf: string[][] = []
    const again = resumed(fakeRunner().runner, {
      records,
      track: async (missing, { created, recorded }) => {
        calls.push(missing.map((t) => t.id))
        recordedOf.push(recorded)
        for (const ticket of missing) {
          await created(ticket.id, 'EXP-7')
        }
      },
    })
    await at(again.actor, 'delivering')

    expect(calls).toEqual([[id.THIRD_TICKET]])
    expect(recordedOf).toEqual([[id.FIRST_TICKET, id.SECOND_TICKET]])
    expect(again.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
    again.actor.stop()
  })
})

describe('a tracker failure', () => {
  it('parks the feature with the reason, and a retry runs the tracking again', async () => {
    const records = fakeRecords()
    let attempts = 0
    const flaky: TrackLive = async (missing, options) => {
      attempts += 1
      if (attempts === 1) {
        throw new Error('tracker answered 500')
      }
      await creating()(missing, options)
    }
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track: flaky })
    await at(run.actor, BLOCK)

    expect(run.actor.getSnapshot().status).toBe('active')
    expect(featureView(id.FEATURE, run.actor.getSnapshot()).upstream).toEqual({
      state: 'waiting',
      step: 'tracking',
      on: 'retry',
      error: 'tracker answered 500',
    })

    run.actor.send({ type: 'retry' })
    await at(run.actor, 'delivering')
    expect(run.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
    run.actor.stop()
  })
})

describe('a tracker failure after some issues were created', () => {
  const failingAfterTwo = (log: string[]): TrackLive => {
    let attempts = 0
    return async (missing, options) => {
      attempts += 1
      if (attempts === 1) {
        await creating(log)(missing.slice(0, 2), options)
        throw new Error('tracker answered 500')
      }
      await creating(log)(missing, options)
    }
  }

  it('creates only the issue it lacks when a retry runs the tracking again', async () => {
    const records = fakeRecords()
    const log: string[] = []
    const run = await startRecorded(pipeline, {
      runner: fakeRunner(three).runner,
      records,
      track: failingAfterTwo(log),
    })
    await at(run.actor, BLOCK)
    await run.send({ type: 'retry' })
    await at(run.actor, 'delivering')

    expect(log).toEqual(['create 01', 'create 02', 'create 03'])
    expect(run.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
    expect(records.lines('feature').filter((line) => line.kind === 'tracked')).toHaveLength(3)
    run.actor.stop()
  })

  it('replays the failure, the retry and the lines after them, and creates nothing', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner(three).runner,
      records,
      track: failingAfterTwo([]),
    })
    await at(run.actor, BLOCK)
    await run.send({ type: 'retry' })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()

    const log: string[] = []
    const again = resumed(fakeRunner().runner, { records, track: creating(log) })
    await at(again.actor, 'delivering')

    expect(log).toEqual([])
    expect(again.actor.getSnapshot().context.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
    again.actor.stop()
  })

  it('parks a resumed record at the failure when no retry follows it', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, {
      runner: fakeRunner(three).runner,
      records,
      track: failingAfterTwo([]),
    })
    await at(run.actor, BLOCK)
    await run.settled()
    run.actor.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      createsIssues: true,
    })
    expect(view.upstream).toEqual({ state: 'waiting', step: 'tracking', on: 'retry', error: 'tracker answered 500' })
  })
})

describe('observing a feature at the tracking state', () => {
  const stoppedAfter =
    (count: number): TrackLive =>
    async (missing, { created }) => {
      for (const ticket of missing.slice(0, count)) {
        await created(ticket.id, `EXP-${Number(ticket.id) + 4}`)
      }
      await new Promise(() => {})
    }

  it('shows the feature waiting in tracking when its record is cut there', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track: stoppedAfter(1) })
    await until(() => records.lines('feature').filter((line) => line.kind === 'tracked').length === 1)
    await run.settled()
    run.actor.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      createsIssues: true,
    })
    expect(view.upstream).toEqual({ state: 'tracking' })
  })

  it('goes on without keys when the project creates no issue, as before', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })
    expect(view.upstream).toEqual({ state: 'done' })
    expect(view.tickets.map((t) => t.trackerKey)).toEqual([undefined, undefined, undefined])
  })

  it('goes on past tracking when lines follow it, though a ticket lacks a key', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()
    await records.append(new ActorId(id.FEATURE), { kind: 'landed', ticket: id.FIRST_TICKET })

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      createsIssues: true,
    })
    expect(view.upstream).toEqual({ state: 'done' })
    expect(view.tickets.map((t) => t.trackerKey)).toEqual([undefined, undefined, undefined])
  })

  it('shows the keys once the record is past tracking', async () => {
    const records = fakeRecords()
    const run = await startRecorded(pipeline, { runner: fakeRunner(three).runner, records, track: creating() })
    await at(run.actor, 'delivering')
    await run.settled()
    run.actor.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
      createsIssues: true,
    })
    expect(view.upstream).toEqual({ state: 'done' })
    expect(view.tickets.map((t) => t.trackerKey)).toEqual(['EXP-5', 'EXP-6', 'EXP-7'])
  })
})
