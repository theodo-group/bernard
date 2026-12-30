import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, GATED_STEPS, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { snapshotWhen } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { ActorView } from '#orchestrator/status/standing.ts'
import type { DeliveredTicket } from '#orchestrator/ticket/ticket-ref.ts'
import { Delivery, type DeliveryContext } from './delivery.ts'
import { createFeatureMachine } from './feature.ts'

const [first, second, third] = [id.FIRST_TICKET, id.SECOND_TICKET, id.THIRD_TICKET]
const pipeline = aPipeline({
  delivery: { graphs: { landing: MERGED_DELIVERY.graphs.ticket, reviewed: { steps: GATED_STEPS } } },
})
const reviewed = (ticketId: TicketId, ...dependsOn: TicketId[]): DeliveredTicket => ({
  id: ticketId,
  graph: 'reviewed',
  dependsOn,
})
const landing = (ticketId: TicketId, ...dependsOn: TicketId[]): DeliveredTicket => ({
  id: ticketId,
  graph: 'landing',
  dependsOn,
})

function deliveryOf(context: Partial<DeliveryContext> & Pick<DeliveryContext, 'tickets'>): Delivery {
  return new Delivery({ pipeline, started: [], done: [], merged: [], landed: [], ...context })
}

describe('a delivered ticket', () => {
  it('is a done ticket whose graph does not end on merge', () => {
    const delivery = deliveryOf({ tickets: [reviewed(first)], started: [first], done: [first] })

    expect(delivery.isDelivered(first)).toBe(true)
  })

  it('is a done ticket whose graph ends on merge once it has landed', () => {
    const tickets = [landing(first)]
    const done = { tickets, started: [first], done: [first], merged: [first] }

    expect(deliveryOf(done).isDelivered(first)).toBe(false)
    expect(deliveryOf({ ...done, landed: [first] }).isDelivered(first)).toBe(true)
  })

  it('is not a ticket that has not ended, even one that landed', () => {
    const delivery = deliveryOf({ tickets: [reviewed(first)], started: [first], landed: [first] })

    expect(delivery.isDelivered(first)).toBe(false)
  })

  it('is a done ticket the feature does not list, landed or not', () => {
    expect(deliveryOf({ tickets: [], done: [first] }).isDelivered(first)).toBe(true)
    expect(deliveryOf({ tickets: [], done: [first], landed: [first] }).isDelivered(first)).toBe(true)
  })

  it('is not an unlisted ticket that is not done', () => {
    expect(deliveryOf({ tickets: [], done: [first] }).isDelivered(second)).toBe(false)
  })
})

describe('a dependency done but not landed', () => {
  const delivery = deliveryOf({
    tickets: [landing(first), reviewed(second, first)],
    started: [first],
    done: [first],
    merged: [first],
  })

  it('is not delivered', () => {
    expect(delivery.isDelivered(first)).toBe(false)
  })

  it('keeps its dependent from being ready', () => {
    expect(delivery.ready()).toEqual([])
  })

  it('is what its dependent waits for', () => {
    expect(delivery.waitingFor(reviewed(second, first))).toEqual([first])
  })
})

describe('the tickets ready to start', () => {
  it('are the tickets not started whose dependencies are all delivered', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second, first), reviewed(third, first, second)],
      started: [first],
      done: [first],
    })

    expect(delivery.ready().map((t) => t.id)).toEqual([second])
  })

  it('leave out a ticket already started, even with no dependency', () => {
    const delivery = deliveryOf({ tickets: [reviewed(first), reviewed(second)], started: [first] })

    expect(delivery.ready().map((t) => t.id)).toEqual([second])
  })

  it('wait for no dependency', () => {
    expect(deliveryOf({ tickets: [reviewed(first)] }).waitingFor(reviewed(first))).toEqual([])
  })
})

describe('stacking', () => {
  it('stacks a ticket on its first dependency done but not merged', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second), reviewed(third, first, second)],
      done: [first, second],
      merged: [first],
    })

    expect(delivery.stackOn(reviewed(third, first, second))).toBe(second)
  })

  it('stacks a ticket whose dependencies are all merged on none', () => {
    const delivery = deliveryOf({ tickets: [reviewed(first)], done: [first], merged: [first] })

    expect(delivery.stackOn(reviewed(second, first))).toBeUndefined()
  })

  it('starts a ticket that does not land above one unmerged dependency', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second, first)],
      started: [first],
      done: [first],
    })

    expect([delivery.startable().map((t) => t.id), delivery.stuck()]).toEqual([[second], []])
  })

  it('leaves stuck a ticket that does not land above two unmerged dependencies', () => {
    const stuck = reviewed(third, first, second)
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second), stuck],
      started: [first, second],
      done: [first, second],
    })

    expect([delivery.startable(), delivery.stuck().map((t) => t.id)]).toEqual([[], [third]])
    expect(delivery.stuckReason(stuck)).toBe(
      'ticket 03 depends on 01, 02, done but not merged: a ticket can stack on one unmerged ticket only',
    )
  })

  it('leaves stuck a ticket that lands above one unmerged dependency', () => {
    const stuck = landing(second, first)
    const delivery = deliveryOf({ tickets: [reviewed(first), stuck], started: [first], done: [first] })

    expect([delivery.startable(), delivery.stuck().map((t) => t.id)]).toEqual([[], [second]])
    expect(delivery.stuckReason(stuck)).toBe('ticket 02 ends on merge, so it cannot depend on 01, done but not merged')
  })

  it('starts a ticket that lands once its dependency is merged and landed', () => {
    const delivery = deliveryOf({
      tickets: [landing(first), landing(second, first)],
      started: [first],
      done: [first],
      merged: [first],
      landed: [first],
    })

    expect([delivery.startable().map((t) => t.id), delivery.stuck()]).toEqual([[second], []])
  })
})

describe('the end of the delivery', () => {
  const tickets = [reviewed(first), landing(second)]

  it('comes once every ticket is delivered', () => {
    const delivery = deliveryOf({ tickets, done: [first, second], merged: [second], landed: [second] })

    expect(delivery.allDelivered()).toBe(true)
  })

  it('waits for a done ticket to land', () => {
    expect(deliveryOf({ tickets, done: [first, second], merged: [second] }).allDelivered()).toBe(false)
  })

  it('waits for a ticket not done', () => {
    expect(deliveryOf({ tickets, done: [second], merged: [second], landed: [second] }).allDelivered()).toBe(false)
  })
})

describe('the dependents of a ticket', () => {
  const fourth = TicketId.parse('04')

  it('are its dependents, direct or not', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second, first), reviewed(third, second), reviewed(fourth)],
    })

    expect(delivery.dependents(first)).toEqual([second, third])
  })

  it('are found once each through a cycle', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first, third), reviewed(second, first), reviewed(third, second)],
    })

    expect(delivery.dependents(first)).toEqual([second, third, first])
  })

  it('leave out those not started when only the started are asked', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second, first), reviewed(third, second)],
      started: [first, third],
    })

    expect(delivery.startedDependents(first)).toEqual([third])
  })
})

describe('the tickets that run', () => {
  it('are those started and not done, whatever else waits', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second), reviewed(third, second)],
      started: [first, second],
      done: [first],
    })

    expect(delivery.running()).toEqual([second])
  })
})

describe('the landing of a ticket', () => {
  it('is told apart from its end', () => {
    const delivery = deliveryOf({ tickets: [landing(first), landing(second)], done: [first, second], landed: [first] })

    expect([delivery.hasLanded(first), delivery.hasLanded(second)]).toEqual([true, false])
  })
})

describe('the view of each ticket', () => {
  const running: ActorView = { state: 'running', step: id.defaultStep('implement'), attempt: 1, crashes: 0 }
  const delivery = deliveryOf({
    tickets: [{ ...reviewed(first), trackerKey: 'DATA-14' }, reviewed(second), reviewed(third, first, second)],
    started: [first, second],
    done: [first],
  })

  it('is done once the ticket is, even while its machine still stands somewhere, with its tracker key', () => {
    expect(delivery.ticketViews(() => running)[0]).toEqual({ ticket: first, trackerKey: 'DATA-14', state: 'done' })
  })

  it('is where its machine stands for a ticket that runs', () => {
    const [, view] = delivery.ticketViews((ticket) => (ticket === second ? running : undefined))

    expect(view).toEqual({ ticket: second, ...running })
  })

  it('names only the dependencies left to deliver for a ticket with no machine', () => {
    expect(delivery.ticketViews(() => undefined)[2]).toEqual({ ticket: third, state: 'not started', after: [second] })
  })
})

describe('a delivery that changes', () => {
  const context: DeliveryContext = {
    pipeline,
    tickets: [reviewed(first), landing(second), landing(third, second)],
    started: [first, second],
    done: [first],
    merged: [],
    landed: [],
  }

  it('keeps the tickets started before beside those that start', () => {
    expect(new Delivery(context).withStarted([third])).toEqual({ started: [first, second, third] })
  })

  it('records a ticket done and merged beside those done before', () => {
    expect(new Delivery(context).withDone({ ticket: second, merged: true })).toEqual({
      done: [first, second],
      merged: [second],
    })
  })

  it('leaves the merged tickets as they were when a ticket is done but not merged', () => {
    const merged = { ...context, merged: [first] }

    expect(new Delivery(merged).withDone({ ticket: second, merged: false })).toEqual({
      done: [first, second],
      merged: [first],
    })
  })

  it('starts the dependent of a ticket once its landing is recorded', () => {
    const done = { ...context, done: [first, second], merged: [second] }
    const landed = { ...done, ...new Delivery(done).withLanded(second) }

    expect(new Delivery(done).startable()).toEqual([])
    expect(new Delivery(landed).startable().map((t) => t.id)).toEqual([third])
  })

  it('is held with the tickets the block parked, until it is released', () => {
    const held = { ...context, ...new Delivery(context).withHeld({ reason: 'wrong scope', tickets: [second] }) }
    const released = { ...held, ...new Delivery(held).withRelease() }

    expect(held.held).toEqual({ reason: 'wrong scope', tickets: [second] })
    expect([context, held, released].map((state) => new Delivery(state).isHeld)).toEqual([false, true, false])
    expect([context, held, released].map((state) => new Delivery(state).parked())).toEqual([[], [second], []])
  })

  it('leaves the state it was built from untouched', () => {
    const { pipeline: _, ...state } = context
    const before = structuredClone(state)
    const delivery = new Delivery(context)
    delivery.withStarted([third])
    delivery.withDone({ ticket: second, merged: true })
    delivery.withLanded(second)
    delivery.withHeld({ reason: 'wrong scope', tickets: [second] })

    expect(context).toEqual({ pipeline, ...before })
  })
})

const INPUTS = ['naming', 'pipeline']

function nonPlainPaths(value: unknown, path = 'context'): string[] {
  if (typeof value !== 'object' || value === null) {
    return typeof value === 'function' ? [path] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => nonPlainPaths(item, `${path}[${i}]`))
  }
  if (value instanceof ActorId || value instanceof AttemptRef) {
    return []
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    return [path]
  }
  return Object.entries(value)
    .filter(([key]) => !INPUTS.includes(key))
    .flatMap(([key, item]) => nonPlainPaths(item, `${path}.${key}`))
}

describe('the context of a feature that delivers', () => {
  it('stays plain data once its tickets start', async () => {
    const upstream = aPipeline({ upstream: aLinearUpstream() })
    const { runner } = fakeRunner({ tickets: [{ tickets: [{ id: first, dependsOn: [] }] }] })
    const actor = createActor(createFeatureMachine(upstream, { runner }), {
      input: { actorId: new ActorId(id.FEATURE), naming: DEFAULT_BRANCH_NAMING, pipeline: upstream },
    }).start()

    const { context } = await snapshotWhen(actor, (s) => ActorId.forTicket(id.FEATURE, first).machineId in s.children)

    expect(context.started).toEqual([first])
    expect(nonPlainPaths(context)).toEqual([])
    expect(nonPlainPaths(actor.getPersistedSnapshot())).toEqual([])
  })
})
