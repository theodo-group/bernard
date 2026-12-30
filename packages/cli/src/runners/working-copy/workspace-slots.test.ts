import { getEventListeners } from 'node:events'
import { id } from '@bernard/testing/ids'
import { describe, expect, it, vi } from 'vitest'
import {
  canStart,
  type QueuePlace,
  reserveOf,
  takeWorkspaceSlot,
  type WorkspaceSlotClaim,
  type WorkspaceSlotKind,
  workspaceSlots,
} from './workspace-slots.ts'

function feature(name: string): WorkspaceSlotClaim {
  return { kind: 'feature', name }
}

function ticket(name: string): WorkspaceSlotClaim {
  return { kind: 'ticket', name }
}

function holding(others: WorkspaceSlotClaim[], { limit = 6 }: { limit?: number } = {}) {
  const held = new Map<string, WorkspaceSlotKind>(others.map(({ kind, name }) => [name, kind]))
  const taken: string[] = []
  const queue = workspaceSlots(
    {
      count: async () => ({
        features: [...held.values()].filter((kind) => kind === 'feature').length,
        total: held.size,
      }),
      take: async ({ kind, name }) => {
        taken.push(name)
        held.set(name, kind)
        return () => held.delete(name)
      },
    },
    { limit, pollMs: 5 },
  )
  const started: string[] = []
  const told: Record<string, QueuePlace[]> = {}
  const acquire = (claim: WorkspaceSlotClaim, signal?: AbortSignal) =>
    queue
      .acquire(claim, {
        onQueued: (place) => {
          told[claim.name] = [...(told[claim.name] ?? []), place]
        },
        ...(signal !== undefined && { signal }),
      })
      .then(() => {
        started.push(claim.name)
      })
  return { queue, held, taken, started, told, acquire }
}

const tickets = (count: number, from = 1) => Array.from({ length: count }, (_, index) => ticket(`t${from + index}`))

describe('the ticket reserve', () => {
  it.each([
    { limit: 2, reserve: 1 },
    { limit: 3, reserve: 1 },
    { limit: 5, reserve: 1 },
    { limit: 6, reserve: 2 },
    { limit: 9, reserve: 3 },
  ])('is $reserve of a limit of $limit', ({ limit, reserve }) => {
    expect(reserveOf(limit)).toBe(reserve)
  })
})

describe('whether a workspace can take a slot', () => {
  it.each([
    { kind: 'feature', features: 3, total: 3, can: true, as: 'a fourth feature starts with 6' },
    { kind: 'feature', features: 4, total: 4, can: false, as: 'a fifth feature is refused with 6' },
    { kind: 'feature', features: 3, total: 6, can: false, as: 'a feature is refused once every slot is held' },
    { kind: 'ticket', features: 4, total: 5, can: true, as: 'a ticket starts on the last free slot of 6' },
    { kind: 'ticket', features: 1, total: 6, can: false, as: 'a ticket is refused once 6 slots are held' },
  ] as const)('$as', ({ kind, features, total, can }) => {
    expect(canStart({ limit: 6, features, total, kind })).toBe(can)
  })

  it.each([
    { kind: 'feature', features: 0, total: 1, can: true, as: 'a feature starts alone with 2' },
    { kind: 'feature', features: 1, total: 1, can: false, as: 'a second feature is refused with 2' },
    { kind: 'ticket', features: 1, total: 1, can: true, as: 'a ticket starts beside a feature with 2' },
    { kind: 'ticket', features: 1, total: 2, can: false, as: 'a ticket is refused once 2 slots are held' },
  ] as const)('$as', ({ kind, features, total, can }) => {
    expect(canStart({ limit: 2, features, total, kind })).toBe(can)
  })
})

describe('the workspace slots', () => {
  it('give a free slot at once, without queuing', async () => {
    const { acquire, started, told, taken } = holding([feature('f1')])

    await acquire(ticket('t1'))

    expect(started).toEqual(['t1'])
    expect(taken).toEqual(['t1'])
    expect(told).toEqual({})
  })

  it('give a claim that holds a slot already its slot again, without taking another', async () => {
    const { acquire, taken } = holding([])
    await acquire(ticket('t1'))

    await acquire(ticket('t1'))

    expect(taken).toEqual(['t1'])
  })

  it('adopt a slot the adapter finds the claim holds already, even at the limit, and free it on release', async () => {
    const released: string[] = []
    const take = vi.fn(async () => () => undefined)
    const queue = workspaceSlots(
      {
        count: async () => ({ features: 1, total: 2 }),
        take,
        adopt: ({ name }) => (name === 't1' ? () => released.push(name) : undefined),
      },
      { limit: 2, pollMs: 5 },
    )
    const onQueued = vi.fn()

    await queue.acquire(ticket('t1'), { onQueued })
    queue.release('t1')

    expect(onQueued).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    expect(released).toEqual(['t1'])
  })

  it('start a queued claim once the adapter finds it handed to this process, even at the limit', async () => {
    let handed = false
    const take = vi.fn(async () => () => undefined)
    const queue = workspaceSlots(
      {
        count: async () => ({ features: 1, total: 2 }),
        take,
        adopt: () => (handed ? () => undefined : undefined),
      },
      { limit: 2, pollMs: 5 },
    )
    const onQueued = vi.fn()
    const waiting = queue.acquire(feature('f1'), { onQueued })
    await vi.waitFor(() => expect(onQueued).toHaveBeenCalledWith({ place: 1, of: 1 }))

    handed = true
    await waiting

    expect(take).not.toHaveBeenCalled()
  })

  it('queue a ticket while every slot is held, telling its place, and start it once one frees', async () => {
    const { acquire, held, started, told } = holding([feature('f1'), ...tickets(5)])
    const waiting = acquire(ticket('t6'))
    await vi.waitFor(() => expect(told.t6).toEqual([{ place: 1, of: 1 }]))
    expect(started).toEqual([])

    held.delete('t1')
    await waiting

    expect(started).toEqual(['t6'])
  })

  it('start two waiting tickets first in, first out', async () => {
    const { acquire, queue, held, started, told } = holding([feature('f1')], { limit: 2 })
    await acquire(ticket('t1'))
    const first = acquire(ticket('t2'))
    const second = acquire(ticket('t3'))
    await vi.waitFor(() => expect(told.t3).toEqual([{ place: 2, of: 2 }]))
    expect(told.t2).toEqual([{ place: 1, of: 2 }])

    queue.release('t1')
    await first
    await vi.waitFor(() =>
      expect(told.t3).toEqual([
        { place: 2, of: 2 },
        { place: 1, of: 1 },
      ]),
    )
    expect(started).toEqual(['t1', 't2'])
    expect(held.has('t1')).toBe(false)

    queue.release('t2')
    await second
    expect(started).toEqual(['t1', 't2', 't3'])
  })

  it('start a ticket on a reserved slot while a feature waits ahead of it', async () => {
    const { acquire, started, told } = holding([feature('f1')], { limit: 2 })
    const abort = new AbortController()
    const refused = acquire(feature('f2'), abort.signal)
    await vi.waitFor(() => expect(told.f2).toEqual([{ place: 1, of: 1 }]))

    await acquire(ticket('t1'))

    expect(started).toEqual(['t1'])
    abort.abort(new Error('done'))
    await expect(refused).rejects.toThrow('done')
  })

  it('drop an aborted claim from the queue, and tell the one behind it its new place', async () => {
    const { acquire, held, started, told } = holding([feature('f1'), ticket('t1')], { limit: 2 })
    const abort = new AbortController()
    const dropped = acquire(ticket('t2'), abort.signal)
    const behind = acquire(ticket('t3'))
    await vi.waitFor(() => expect(told.t3).toEqual([{ place: 2, of: 2 }]))

    abort.abort(new Error('launch dropped'))
    await expect(dropped).rejects.toThrow('launch dropped')
    await vi.waitFor(() =>
      expect(told.t3).toEqual([
        { place: 2, of: 2 },
        { place: 1, of: 1 },
      ]),
    )
    held.delete('t1')
    await behind

    expect(started).toEqual(['t3'])
  })

  it('refuse a claim whose signal is aborted already, taking nothing', async () => {
    const { acquire, taken } = holding([])

    await expect(acquire(ticket('t1'), AbortSignal.abort(new Error('closed')))).rejects.toThrow('closed')
    expect(taken).toEqual([])
  })

  it('reject every waiting claim when the slots cannot be counted', async () => {
    let fails = false
    const queue = workspaceSlots(
      {
        count: async () => {
          if (fails) {
            throw new Error('coder list failed')
          }
          return { features: 1, total: 2 }
        },
        take: async () => () => undefined,
      },
      { limit: 2, pollMs: 5 },
    )
    const onQueued = vi.fn()
    const first = queue.acquire(ticket('t1'), { onQueued })
    const second = queue.acquire(ticket('t2'), { onQueued })
    await vi.waitFor(() => expect(onQueued).toHaveBeenCalledTimes(2))

    fails = true

    await expect(first).rejects.toThrow('coder list failed')
    await expect(second).rejects.toThrow('coder list failed')
  })

  it('treat a failed count as a missed poll, and start the queued claim once a count succeeds again', async () => {
    let calls = 0
    const queue = workspaceSlots(
      {
        count: async () => {
          calls += 1
          if (calls === 2 || calls === 3) {
            throw new Error('coder list failed')
          }
          return calls === 1 ? { features: 1, total: 2 } : { features: 1, total: 1 }
        },
        take: async () => () => undefined,
      },
      { limit: 2, pollMs: 5 },
    )

    await expect(queue.acquire(ticket('t1'), { onQueued: () => {} })).resolves.toBeUndefined()
    expect(calls).toBe(4)
  })

  it('reject the claim whose slot cannot be taken, and hold no slot for it', async () => {
    const queue = workspaceSlots(
      {
        count: async () => ({ features: 0, total: 0 }),
        take: async () => {
          throw new Error('the claim file is held')
        },
      },
      { limit: 2, pollMs: 5 },
    )

    await expect(queue.acquire(ticket('t1'), { onQueued: () => {} })).rejects.toThrow('the claim file is held')
    await expect(queue.acquire(ticket('t1'), { onQueued: () => {} })).rejects.toThrow('the claim file is held')
  })

  it('count what the adapter counts', async () => {
    const { queue } = holding([feature('f1'), ...tickets(2)])

    expect(await queue.held()).toEqual({ features: 1, total: 3 })
  })

  it('detach the abort listener of a claim once it holds its slot', async () => {
    const { queue } = holding([])
    const controller = new AbortController()

    await queue.acquire(ticket('t1'), { onQueued: () => {}, signal: controller.signal })

    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })

  it('detach the abort listener of a claim that is aborted while it waits', async () => {
    const { queue } = holding(tickets(6))
    const controller = new AbortController()
    const waiting = queue.acquire(ticket('t7'), { onQueued: () => {}, signal: controller.signal })
    const rejected = expect(waiting).rejects.toThrow('closed')

    controller.abort(new Error('closed'))

    await rejected
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })

  it('keep a slot for a running claim at the limit, without queueing it', async () => {
    const { queue, taken } = holding(tickets(6))

    await queue.keep(ticket('t7'))

    expect(taken).toEqual(['t7'])
    expect(await queue.held()).toEqual({ features: 0, total: 7 })
  })

  it('keep a slot once for a claim it holds already', async () => {
    const { queue, taken } = holding([])
    await queue.keep(ticket('t1'))

    await queue.keep(ticket('t1'))

    expect(taken).toEqual(['t1'])
  })
})

describe('taking a workspace slot for a step', () => {
  const failing = () =>
    workspaceSlots(
      {
        count: async () => {
          throw new Error('coder list failed')
        },
        take: async () => () => undefined,
      },
      { limit: 2, pollMs: 1 },
    )
  const settledWithin = async (promise: Promise<unknown>, ms: number) =>
    Promise.race([promise.then(() => 'settled'), new Promise((resolve) => setTimeout(() => resolve('pending'), ms))])

  it('reject the step when the slots cannot be counted and the run is not stopped, reporting no queue', async () => {
    const events: unknown[] = []
    const taking = takeWorkspaceSlot(failing(), {
      owner: { feature: id.FEATURE, ticket: id.FIRST_TICKET },
      name: 'invoices-01',
      emit: (e) => events.push(e),
    })

    await expect(taking).rejects.toThrow('coder list failed')
    expect(events).toEqual([])
  })

  it('report a queued ticket out of the queue when its claim fails, and nothing for its retry that takes a free slot', async () => {
    const events: unknown[] = []
    let slots: 'full' | 'uncountable' | 'free' = 'full'
    const queue = workspaceSlots(
      {
        count: async () => {
          if (slots === 'uncountable') {
            throw new Error('coder list failed')
          }
          return { features: 1, total: slots === 'full' ? 2 : 1 }
        },
        take: async () => () => undefined,
      },
      { limit: 2, pollMs: 1 },
    )
    const claim = () =>
      takeWorkspaceSlot(queue, {
        owner: { feature: id.FEATURE, ticket: id.SECOND_TICKET },
        name: 'invoices-02',
        emit: (e) => events.push(e),
      })
    const taking = claim()
    await vi.waitFor(() => expect(events).toHaveLength(1))

    slots = 'uncountable'
    await expect(taking).rejects.toThrow('coder list failed')
    slots = 'free'
    await claim()

    expect(events).toEqual([
      { type: 'environment', where: 'invoices-02', action: 'queue', ticket: '02', place: 1, of: 1 },
      { type: 'environment', where: 'invoices-02', action: 'unqueue', ticket: '02', error: 'coder list failed' },
    ])
  })

  it('never settle a claim whose run was stopped while it waited', async () => {
    const controller = new AbortController()
    controller.abort(new Error('stopped'))

    const taking = takeWorkspaceSlot(failing(), {
      owner: { feature: id.FEATURE, ticket: id.FIRST_TICKET },
      name: 'invoices-01',
      emit: () => {},
      signal: controller.signal,
    })

    expect(
      await settledWithin(
        taking.catch(() => undefined),
        50,
      ),
    ).toBe('pending')
  })

  it('report nothing more, and never settle, for a claim queued when its run stopped', async () => {
    const events: unknown[] = []
    const controller = new AbortController()
    const queue = workspaceSlots(
      { count: async () => ({ features: 1, total: 1 }), take: async () => () => undefined },
      { limit: 1, pollMs: 1 },
    )
    const taking = takeWorkspaceSlot(queue, {
      owner: { feature: id.FEATURE, ticket: id.SECOND_TICKET },
      name: 'invoices-02',
      emit: (e) => events.push(e),
      signal: controller.signal,
    })
    await vi.waitFor(() => expect(events).toHaveLength(1))

    controller.abort(new Error('stopped'))

    expect(
      await settledWithin(
        taking.catch(() => undefined),
        50,
      ),
    ).toBe('pending')
    expect(events).toEqual([
      { type: 'environment', where: 'invoices-02', action: 'queue', ticket: '02', place: 1, of: 1 },
    ])
  })

  it('claim a feature slot for a feature owner, and tell its place while queued', async ({ onTestFinished }) => {
    const events: unknown[] = []
    const stopped = new AbortController()
    onTestFinished(() => stopped.abort(new Error('stopped')))
    const queue = workspaceSlots(
      { count: async () => ({ features: 1, total: 1 }), take: async () => () => undefined },
      { limit: 1, pollMs: 1 },
    )
    void takeWorkspaceSlot(queue, {
      owner: { feature: id.FEATURE },
      name: 'invoices-plan',
      emit: (e) => events.push(e),
      signal: stopped.signal,
    })

    await vi.waitFor(() =>
      expect(events).toEqual([{ type: 'environment', where: 'invoices-plan', action: 'queue', place: 1, of: 1 }]),
    )
  })

  it('report a ticket queued at its place, then the slot it takes once one frees', async () => {
    const events: unknown[] = []
    let total = 2
    const queue = workspaceSlots(
      { count: async () => ({ features: 1, total }), take: async () => () => undefined },
      { limit: 2, pollMs: 1 },
    )
    const taking = takeWorkspaceSlot(queue, {
      owner: { feature: id.FEATURE, ticket: id.SECOND_TICKET },
      name: 'invoices-02',
      emit: (e) => events.push(e),
    })
    await vi.waitFor(() => expect(events).toHaveLength(1))

    total = 1
    await taking

    expect(events).toEqual([
      { type: 'environment', where: 'invoices-02', action: 'queue', ticket: '02', place: 1, of: 1 },
      { type: 'environment', where: 'invoices-02', action: 'unqueue', ticket: '02' },
    ])
  })

  it('report nothing for a ticket that takes a free slot at once', async () => {
    const events: unknown[] = []
    const queue = workspaceSlots(
      { count: async () => ({ features: 1, total: 1 }), take: async () => () => undefined },
      { limit: 2, pollMs: 1 },
    )

    await takeWorkspaceSlot(queue, {
      owner: { feature: id.FEATURE, ticket: id.SECOND_TICKET },
      name: 'invoices-02',
      emit: (e) => events.push(e),
    })

    expect(events).toEqual([])
  })
})
