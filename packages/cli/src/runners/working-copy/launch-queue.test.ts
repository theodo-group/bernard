import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { HolderUnknownError } from '#cli/processes/lock.ts'
import { type Host, localHost } from '#cli/processes/processes.ts'
import type { FeatureSlot } from './feature-slot.ts'
import { queueLaunch } from './launch-queue.ts'
import type { QueuePlace } from './workspace-slots.ts'

const SCRATCH = 'tmp/factory'

function machine({ limit = 2 }: { limit?: number } = {}) {
  const root = tempFolder('launch-queue-')
  let held = 0
  let most = 0
  const handed: number[] = []
  function slotOf(overrides: Partial<FeatureSlot> = {}): FeatureSlot {
    return {
      limit,
      held: async () => ({ features: held, total: held }),
      take: async () => {
        held += 1
        most = Math.max(most, held)
      },
      handOver: (pid) => {
        handed.push(pid)
      },
      release: () => undefined,
      ...overrides,
    }
  }
  const told: QueuePlace[][] = []
  const launch = (
    slot: FeatureSlot,
    { signal, host, check }: { signal?: AbortSignal; host?: Host; check?: () => void } = {},
  ) => {
    const places: QueuePlace[] = []
    told.push(places)
    const taken = queueLaunch(slot, {
      root,
      scratch: SCRATCH,
      pollMs: 5,
      signal,
      host,
      check,
      onQueued: (place) => {
        places.push(place)
      },
    })
    onTestFinished(async () => {
      const left = await taken.catch(() => undefined)
      left?.release()
    })
    return taken
  }
  return {
    root,
    slotOf,
    launch,
    told,
    handed,
    free: () => {
      held -= 1
    },
    most: () => most,
    launches: () => {
      const dir = join(root, SCRATCH, 'launches')
      return existsSync(dir) ? readdirSync(dir) : []
    },
    launchLock: join(root, SCRATCH, 'launch.lock'),
  }
}

// Warning: above the highest pid of Linux and macOS, so no process ever has it.
const DEAD_PID = 2 ** 30

describe('a launch', () => {
  it('takes a free slot at once, telling no place', async () => {
    const { slotOf, launch, told, most } = machine()

    await launch(slotOf())

    expect(told).toEqual([[]])
    expect(most()).toBe(1)
  })

  it('waits while no slot is free, telling its place once, and takes the slot once one frees', async () => {
    const { slotOf, launch, told, free, most } = machine()
    const first = await launch(slotOf())
    first.handOver(4242)

    const waiting = launch(slotOf())
    await vi.waitFor(() => expect(told[1]).toEqual([{ place: 1, of: 1 }]))
    await new Promise((resolve) => setTimeout(resolve, 30))
    free()
    await waiting

    expect(told[1]).toEqual([{ place: 1, of: 1 }])
    expect(most()).toBe(1)
  })

  it('waits behind a launch still in the queue, and moves to first once that launch hands its slot over', async () => {
    const { slotOf, launch, told, free, most } = machine()
    const first = await launch(slotOf())

    const second = launch(slotOf())
    await vi.waitFor(() => expect(told[1]).toEqual([{ place: 2, of: 2 }]))
    first.handOver(4242)
    await vi.waitFor(() =>
      expect(told[1]).toEqual([
        { place: 2, of: 2 },
        { place: 1, of: 1 },
      ]),
    )
    free()
    await second

    expect(most()).toBe(1)
  })

  it('of two launches started together, takes the one slot for the first only', async () => {
    const { slotOf, launch, told, free, most } = machine()

    const both = [launch(slotOf()), launch(slotOf())]
    const first = await Promise.race(both)
    first.release()
    await vi.waitFor(() => expect(told.flat()).toContainEqual({ place: 1, of: 1 }))
    free()
    await Promise.all(both)

    expect(most()).toBe(1)
  })

  it('waits while another process holds the launch lock, even first in the queue', async () => {
    const { slotOf, launch, told, launchLock } = machine({ limit: 6 })
    mkdirSync(join(launchLock, '..'), { recursive: true })
    writeFileSync(launchLock, JSON.stringify({ pid: process.ppid, since: new Date().toISOString() }))

    const waiting = launch(slotOf())
    await vi.waitFor(() => expect(told[0]).toEqual([{ place: 1, of: 1 }]))
    rmSync(launchLock)
    await waiting

    expect(told[0]).toEqual([{ place: 1, of: 1 }])
  })

  it('hands the slot to the run session it started, and leaves the queue and the launch lock', async () => {
    const { slotOf, launch, handed, launches, launchLock } = machine()
    const release = vi.fn()

    const taken = await launch(slotOf({ release }))
    const whileTaken = { launches: launches().length, locked: existsSync(launchLock) }
    taken.handOver(4242)

    expect(whileTaken).toEqual({ launches: 1, locked: true })
    expect(handed).toEqual([4242])
    expect(release).not.toHaveBeenCalled()
    expect(launches()).toEqual([])
    expect(existsSync(launchLock)).toBe(false)
  })

  it('frees its slot, and leaves the queue and the launch lock, once released', async () => {
    const { slotOf, launch, handed, launches, launchLock } = machine()
    const release = vi.fn()

    const taken = await launch(slotOf({ release }))
    taken.release()

    expect(release).toHaveBeenCalledOnce()
    expect(handed).toEqual([])
    expect(launches()).toEqual([])
    expect(existsSync(launchLock)).toBe(false)
  })

  it('counts no launch of a dead process in its place, and clears it', async () => {
    const { root, slotOf, launch, told, free, launches } = machine()
    const first = await launch(slotOf())
    first.handOver(4242)
    const dir = join(root, SCRATCH, 'launches')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '0-1-1.lock'), JSON.stringify({ pid: DEAD_PID, since: new Date().toISOString() }))

    const waiting = launch(slotOf())
    await vi.waitFor(() => expect(told[1]).toEqual([{ place: 1, of: 1 }]))
    const left = launches()
    free()
    await waiting

    expect(left).not.toContain('0-1-1.lock')
  })

  it('takes nothing once dropped while it waits, and leaves the queue', async () => {
    const { slotOf, launch, told, most, launches } = machine()
    const first = await launch(slotOf())
    first.handOver(4242)
    const dropped = new AbortController()

    const waiting = launch(slotOf(), { signal: dropped.signal })
    await vi.waitFor(() => expect(told[1]).toEqual([{ place: 1, of: 1 }]))
    dropped.abort()

    await expect(waiting).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }))
    expect(most()).toBe(1)
    expect(launches()).toEqual([])
  })

  it('takes nothing when dropped before it starts, and leaves the queue', async () => {
    const { slotOf, launch, most, launches } = machine()
    const dropped = new AbortController()
    dropped.abort()

    await expect(launch(slotOf(), { signal: dropped.signal })).rejects.toThrow(
      expect.objectContaining({ name: 'AbortError' }),
    )
    expect(most()).toBe(0)
    expect(launches()).toEqual([])
  })

  it('fails when the slot cannot be counted, and leaves the launch lock to the next launch', async () => {
    const { slotOf, launch, launches, launchLock } = machine()

    await expect(
      launch(
        slotOf({
          held: async () => {
            throw new Error('coder list failed')
          },
        }),
      ),
    ).rejects.toThrow('coder list failed')
    expect(launches()).toEqual([])
    expect(existsSync(launchLock)).toBe(false)
    await expect(launch(slotOf())).resolves.toBeDefined()
  })

  it('drops the launch, freeing its slot, when dropped while the slot was being counted', async () => {
    const { slotOf, launch, launches, launchLock } = machine()
    const dropped = new AbortController()
    const release = vi.fn()

    const waiting = launch(
      slotOf({
        release,
        held: async () => {
          dropped.abort()
          return { features: 0, total: 0 }
        },
      }),
      { signal: dropped.signal },
    )

    await expect(waiting).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }))
    expect(release).toHaveBeenCalledOnce()
    expect(launches()).toEqual([])
    expect(existsSync(launchLock)).toBe(false)
  })

  it('fails when it cannot tell who holds the launch lock, instead of waiting for it', async () => {
    const { slotOf, launch, launches, launchLock } = machine({ limit: 6 })
    mkdirSync(join(launchLock, '..'), { recursive: true })
    writeFileSync(launchLock, JSON.stringify({ pid: process.ppid, since: new Date().toISOString() }))
    const failingPs: Host = {
      ...localHost,
      run: () => {
        throw Object.assign(new Error('Command failed'), { status: 1 })
      },
    }

    await expect(launch(slotOf(), { host: failingPs })).rejects.toThrow(HolderUnknownError)
    expect(launches()).toEqual([])
  })

  it('takes a slot at once when its feature holds one already, even at the limit', async () => {
    const { slotOf, launch, told, most } = machine()
    const first = await launch(slotOf())
    first.handOver(4242)

    await launch(slotOf({ holding: async () => true }))

    expect(told[1]).toEqual([])
    expect(most()).toBe(2)
  })

  it('waits with 4 features running of a limit of 6, the reserve being left to the tickets', async () => {
    const { slotOf, launch, told, most } = machine({ limit: 6 })
    const dropped = new AbortController()

    const waiting = launch(slotOf({ held: async () => ({ features: 4, total: 4 }) }), { signal: dropped.signal })
    await vi.waitFor(() => expect(told[0]).toEqual([{ place: 1, of: 1 }]))
    dropped.abort()

    await expect(waiting).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }))
    expect(most()).toBe(0)
  })

  it('takes a slot with 3 features running of a limit of 6', async () => {
    const { slotOf, launch, told, most } = machine({ limit: 6 })

    await launch(slotOf({ held: async () => ({ features: 3, total: 3 }) }))

    expect(told[0]).toEqual([])
    expect(most()).toBe(1)
  })

  it('fails with what its check refuses, while it waits, and leaves the queue', async () => {
    const { slotOf, launch, launches, launchLock } = machine()
    const first = await launch(slotOf())
    first.handOver(4242)
    let refusing = false

    const waiting = launch(slotOf(), {
      check: () => {
        if (refusing) {
          throw new Error('feature invoices is driven by process 4242')
        }
      },
    })
    await vi.waitFor(() => expect(launches()).toHaveLength(1))
    refusing = true

    await expect(waiting).rejects.toThrow('feature invoices is driven by process 4242')
    expect(launches()).toEqual([])
    expect(existsSync(launchLock)).toBe(false)
  })

  it('frees the launch lock when its check refuses', async () => {
    const { slotOf, launch, launchLock } = machine()

    await expect(
      launch(slotOf(), {
        check: () => {
          throw new Error('driven')
        },
      }),
    ).rejects.toThrow('driven')
    expect(existsSync(launchLock)).toBe(false)
  })
})
