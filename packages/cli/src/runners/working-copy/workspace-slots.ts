import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import { messageOf } from '#cli/errors.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'

export type WorkspaceSlotKind = 'feature' | 'ticket'

export interface WorkspaceSlotClaim {
  kind: WorkspaceSlotKind
  name: string
}

export interface WorkspaceSlotCount {
  features: number
  total: number
}

export interface QueuePlace {
  place: number
  of: number
}

export interface WorkspaceSlots {
  acquire: (
    claim: WorkspaceSlotClaim,
    options: { onQueued: (place: QueuePlace) => void; signal?: AbortSignal },
  ) => Promise<void>
  keep: (claim: WorkspaceSlotClaim) => Promise<void>
  release: (name: string) => void
  held: () => Promise<WorkspaceSlotCount>
}

export interface WorkspaceSlotSource {
  count: () => Promise<WorkspaceSlotCount>
  take: (claim: WorkspaceSlotClaim) => Promise<() => void>
  adopt?: (claim: WorkspaceSlotClaim) => (() => void) | undefined
}

const SLOT_POLL_MS = 5000

const COUNT_FAILURES_TOLERATED = 3

// Warning: a claim queued when the run stops ends the git turn it waits in, or the stopped run could not park the working copy behind it.
export class StoppedInQueueError extends Error {}

export function takeWorkspaceSlot(
  slots: WorkspaceSlots,
  {
    owner,
    name,
    emit,
    signal,
  }: { owner: RecordOwner; name: string; emit: (event: RunnerEvent) => void; signal?: AbortSignal },
): Promise<void> {
  const ofTicket = owner.ticket === undefined ? {} : { ticket: owner.ticket }
  let queued = false
  return slots
    .acquire(
      { kind: owner.ticket === undefined ? 'feature' : 'ticket', name },
      {
        ...(signal !== undefined && { signal }),
        onQueued: ({ place, of }) => {
          queued = true
          emit({ type: 'environment', where: name, action: 'queue', ...ofTicket, place, of })
        },
      },
    )
    .then(
      () => {
        if (queued) {
          emit({ type: 'environment', where: name, action: 'unqueue', ...ofTicket })
        }
      },
      (error: unknown) => {
        if (signal?.aborted === true) {
          return Promise.reject(new StoppedInQueueError(`the run stopped while ${name} waited for a workspace slot`))
        }
        if (queued) {
          emit({ type: 'environment', where: name, action: 'unqueue', ...ofTicket, error: messageOf(error) })
        }
        return Promise.reject(error)
      },
    )
}

export function reserveOf(limit: number): number {
  return Math.max(1, Math.floor(limit / 3))
}

export function canStart({
  limit,
  features,
  total,
  kind,
}: WorkspaceSlotCount & { limit: number; kind: WorkspaceSlotKind }): boolean {
  if (total >= limit) {
    return false
  }
  return kind === 'ticket' || features + 1 <= limit - reserveOf(limit)
}

interface Waiter {
  claim: WorkspaceSlotClaim
  onQueued: (place: QueuePlace) => void
  told: QueuePlace | undefined
  resolve: () => void
  reject: (error: unknown) => void
}

export function workspaceSlots(
  { count, take, adopt }: WorkspaceSlotSource,
  { limit, pollMs = SLOT_POLL_MS }: { limit: number; pollMs?: number | undefined },
): WorkspaceSlots {
  const held = new Map<string, () => void>()
  const waiting: Waiter[] = []
  let wake: (() => void) | undefined
  let pumping = false
  let failures = 0

  const tell = () => {
    waiting.forEach((waiter, index) => {
      const place = { place: index + 1, of: waiting.length }
      if (waiter.told?.place !== place.place || waiter.told.of !== place.of) {
        waiter.told = place
        waiter.onQueued(place)
      }
    })
  }

  const pause = () =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, pollMs)
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    }).finally(() => {
      wake = undefined
    })

  const grant = async (waiter: Waiter) => {
    waiting.splice(waiting.indexOf(waiter), 1)
    try {
      held.set(waiter.claim.name, await take(waiter.claim))
      waiter.resolve()
    } catch (error) {
      waiter.reject(error)
    }
  }

  // A claim handed to this process while it waits, as a launch hands its slot to the run session it starts, is its own.
  function adoptHanded(): boolean {
    for (const waiter of waiting) {
      const adopted = adopt?.(waiter.claim)
      if (adopted !== undefined) {
        waiting.splice(waiting.indexOf(waiter), 1)
        held.set(waiter.claim.name, adopted)
        waiter.resolve()
        return true
      }
    }
    return false
  }

  async function countOrMiss(): Promise<WorkspaceSlotCount | undefined> {
    try {
      const counted = await count()
      failures = 0
      return counted
    } catch (error) {
      failures += 1
      if (failures >= COUNT_FAILURES_TOLERATED) {
        throw error
      }
      return undefined
    }
  }

  const turn = async () => {
    if (adoptHanded()) {
      return
    }
    const counted = await countOrMiss()
    if (counted === undefined) {
      await pause()
      return
    }
    const next = waiting.find(({ claim }) => canStart({ limit, ...counted, kind: claim.kind }))
    if (next !== undefined) {
      await grant(next)
      return
    }
    tell()
    await pause()
  }

  const pump = async () => {
    pumping = true
    try {
      while (waiting.length > 0) {
        await turn()
      }
    } catch (error) {
      for (const waiter of waiting.splice(0)) {
        waiter.reject(error)
      }
    } finally {
      failures = 0
      pumping = false
    }
  }

  return {
    acquire: (claim, { onQueued, signal }) =>
      new Promise<void>((resolve, reject) => {
        if (held.has(claim.name)) {
          resolve()
          return
        }
        const adopted = adopt?.(claim)
        if (adopted !== undefined) {
          held.set(claim.name, adopted)
          resolve()
          return
        }
        if (signal?.aborted === true) {
          reject(signal.reason)
          return
        }
        const detach = () => signal?.removeEventListener('abort', onAbort)
        const waiter: Waiter = {
          claim,
          onQueued,
          told: undefined,
          resolve: () => {
            detach()
            resolve()
          },
          reject: (error) => {
            detach()
            reject(error)
          },
        }
        function onAbort() {
          const index = waiting.indexOf(waiter)
          if (index !== -1) {
            waiting.splice(index, 1)
            waiter.reject(signal?.reason)
          }
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        waiting.push(waiter)
        if (pumping) {
          wake?.()
        } else {
          void pump()
        }
      }),
    keep: async (claim) => {
      if (!held.has(claim.name)) {
        held.set(claim.name, adopt?.(claim) ?? (await take(claim)))
      }
    },
    release: (name) => {
      held.get(name)?.()
      held.delete(name)
      wake?.()
    },
    held: count,
  }
}
