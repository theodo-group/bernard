import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { TicketId } from '@bernard/contracts/ids'
import { fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, GATED_STEPS, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { snapshotWhen } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { DeliveredTicket } from '#orchestrator/ticket/ticket-ref.ts'
import { Delivery, type DeliveryContext } from './delivery.ts'
import { createFeatureMachine, ticketActorId } from './feature.ts'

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
  return new Delivery({ pipeline, started: [], done: [], landed: [], ...context })
}

describe('a delivered ticket', () => {
  it('is a done ticket whose graph does not end on merge', () => {
    const delivery = deliveryOf({ tickets: [reviewed(first)], started: [first], done: [first] })

    expect(delivery.isDelivered(first)).toBe(true)
  })

  it('is a done ticket whose graph ends on merge once it has landed', () => {
    const tickets = [landing(first)]
    const done = { tickets, started: [first], done: [first] }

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

describe('a dependent', () => {
  it('starts once every dependency is done and each one that ends on merge has landed', () => {
    const delivery = deliveryOf({
      tickets: [landing(first), reviewed(second), reviewed(third, first, second)],
      started: [first, second],
      done: [first, second],
      landed: [first],
    })

    expect(delivery.ready().map((t) => t.id)).toEqual([third])
  })

  it('waits for a dependency that ends on merge until it has landed', () => {
    const delivery = deliveryOf({
      tickets: [landing(first), reviewed(second), reviewed(third, first, second)],
      started: [first, second],
      done: [first, second],
    })

    expect([delivery.ready(), delivery.waitingFor(reviewed(third, first, second))]).toEqual([[], [first]])
  })

  it('waits for a dependency that ends on report until it is done', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second), reviewed(third, first, second)],
      started: [first, second],
      done: [first],
    })

    expect([delivery.ready(), delivery.waitingFor(reviewed(third, first, second))]).toEqual([[], [second]])
  })

  it('that ends on merge starts once its two dependencies that end on report are done', () => {
    const delivery = deliveryOf({
      tickets: [reviewed(first), reviewed(second), landing(third, first, second)],
      started: [first, second],
      done: [first, second],
    })

    expect(delivery.ready().map((t) => t.id)).toEqual([third])
  })
})

describe('the reports a ticket reads', () => {
  it('name each dependency that ends on report with its report step, and no dependency that ends on merge', () => {
    const delivery = deliveryOf({ tickets: [landing(first), reviewed(second), reviewed(third, first, second)] })

    expect(delivery.reports(reviewed(third, first, second))).toEqual([{ ticket: second, step: 'report' }])
  })

  it('are none for a ticket whose dependencies all end on merge', () => {
    const delivery = deliveryOf({ tickets: [landing(first), landing(second, first)] })

    expect(delivery.reports(landing(second, first))).toEqual([])
  })

  it('are none for a ticket without dependencies', () => {
    expect(deliveryOf({ tickets: [reviewed(first)] }).reports(reviewed(first))).toEqual([])
  })

  it('leave out a dependency the feature does not list', () => {
    expect(deliveryOf({ tickets: [reviewed(second, first)] }).reports(reviewed(second, first))).toEqual([])
  })
})

describe('the end of the delivery', () => {
  const tickets = [reviewed(first), landing(second)]

  it('comes once every ticket is delivered', () => {
    const delivery = deliveryOf({ tickets, done: [first, second], landed: [second] })

    expect(delivery.allDelivered()).toBe(true)
  })

  it('waits for a done ticket to land', () => {
    expect(deliveryOf({ tickets, done: [first, second] }).allDelivered()).toBe(false)
  })

  it('waits for a ticket not done', () => {
    expect(deliveryOf({ tickets, done: [second], landed: [second] }).allDelivered()).toBe(false)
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

const INPUTS = ['naming', 'pipeline']

function nonPlainPaths(value: unknown, path = 'context'): string[] {
  if (typeof value !== 'object' || value === null) {
    return typeof value === 'function' ? [path] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => nonPlainPaths(item, `${path}[${i}]`))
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
      input: { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, pipeline: upstream },
    }).start()

    const { context } = await snapshotWhen(actor, (s) => ticketActorId(first) in s.children)

    expect(context.started).toEqual([first])
    expect(nonPlainPaths(context)).toEqual([])
    expect(nonPlainPaths(actor.getPersistedSnapshot())).toEqual([])
  })
})
