import type { FeatureName } from '@bernard/contracts/ids'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import { messageOf } from '#cli/errors.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import type { FeatureSlot } from './feature-slot.ts'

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

export interface QueueListener {
  onQueued: (place: QueuePlace) => void
  onUnqueued?: (error?: unknown) => void
  signal?: AbortSignal
}

const SLOT_POLL_MS = 5000

const COUNT_FAILURES_TOLERATED = 3

// Warning: a claim queued when the run stops ends the git turn it waits in, or the stopped run could not park the working copy behind it.
export class StoppedInQueueError extends Error {}

export async function takeWorkspaceSlot(
  slots: WorkspaceSlots,
  { owner, emit, signal }: { owner: RecordOwner; emit: (event: RunnerEvent) => void; signal?: AbortSignal },
) {
  const claim = slots.claimOf(owner)
  const queued = {
    type: 'environment',
    where: claim.name,
    ...(owner.ticket !== undefined && { ticket: owner.ticket }),
  } as const
  try {
    await slots.acquire(claim, {
      ...(signal !== undefined && { signal }),
      onQueued: ({ place, of }) => emit({ ...queued, action: 'queue', place, of }),
      onUnqueued: (error) =>
        emit({ ...queued, action: 'unqueue', ...(error !== undefined && { error: messageOf(error) }) }),
    })
  } catch (error) {
    if (signal?.aborted === true) {
      throw new StoppedInQueueError(`the run stopped while ${claim.name} waited for a workspace slot`)
    }
    throw error
  }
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

export abstract class WorkspaceSlots {
  private readonly limit: number
  private readonly pollMs: number
  private readonly releases = new Map<string, () => void>()
  private readonly waiting: Waiter[] = []
  private wake: (() => void) | undefined
  private isPumping = false
  private failures = 0

  constructor({ limit, pollMs = SLOT_POLL_MS }: { limit: number; pollMs?: number | undefined }) {
    this.limit = limit
    this.pollMs = pollMs
  }

  abstract held(): Promise<WorkspaceSlotCount>
  protected abstract nameOf(owner: RecordOwner): string
  protected abstract take(claim: WorkspaceSlotClaim): Promise<() => void>
  protected abstract adopt(claim: WorkspaceSlotClaim): (() => void) | undefined
  protected abstract isHolding(claim: WorkspaceSlotClaim): Promise<boolean>
  protected abstract refuseDriven(feature: FeatureName): void
  protected abstract handTo(claim: WorkspaceSlotClaim, pid: number): void

  claimOf(owner: RecordOwner): WorkspaceSlotClaim {
    return { kind: owner.ticket === undefined ? 'feature' : 'ticket', name: this.nameOf(owner) }
  }

  ofFeature(feature: FeatureName): FeatureSlot {
    const claim = this.claimOf({ feature })
    return {
      limit: this.limit,
      held: () => this.held(),
      holding: () => this.isHolding(claim),
      take: async () => {
        this.refuseDriven(feature)
        await this.keep(claim)
      },
      handOver: (pid) => {
        this.handTo(claim, pid)
        this.release(claim.name)
      },
      release: () => this.release(claim.name),
    }
  }

  async acquire(claim: WorkspaceSlotClaim, { onQueued, onUnqueued, signal }: QueueListener) {
    if (this.releases.has(claim.name) || this.adoptOwn(claim)) {
      return
    }
    signal?.throwIfAborted()
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const waiter: Waiter = {
      claim,
      onQueued,
      told: undefined,
      resolve: () => {
        if (waiter.told !== undefined) {
          onUnqueued?.()
        }
        resolve()
      },
      reject: (error) => {
        if (waiter.told !== undefined && signal?.aborted !== true) {
          onUnqueued?.(error)
        }
        reject(error)
      },
    }
    const onAbort = () => {
      if (this.leave(waiter)) {
        waiter.reject(signal?.reason)
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    this.waiting.push(waiter)
    if (this.isPumping) {
      this.wake?.()
    } else {
      void this.pump()
    }
    try {
      await promise
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  async keep(claim: WorkspaceSlotClaim) {
    if (!this.releases.has(claim.name) && !this.adoptOwn(claim)) {
      this.releases.set(claim.name, await this.take(claim))
    }
  }

  free(owner: RecordOwner) {
    this.release(this.claimOf(owner).name)
  }

  release(name: string) {
    this.releases.get(name)?.()
    this.releases.delete(name)
    this.wake?.()
  }

  private adoptOwn(claim: WorkspaceSlotClaim) {
    const adopted = this.adopt(claim)
    if (adopted === undefined) {
      return false
    }
    this.releases.set(claim.name, adopted)
    return true
  }

  private leave(waiter: Waiter) {
    const index = this.waiting.indexOf(waiter)
    if (index === -1) {
      return false
    }
    this.waiting.splice(index, 1)
    return true
  }

  private async pump() {
    this.isPumping = true
    try {
      while (this.waiting.length > 0) {
        await this.turn()
      }
    } catch (error) {
      for (const waiter of this.waiting.splice(0)) {
        waiter.reject(error)
      }
    } finally {
      this.failures = 0
      this.isPumping = false
    }
  }

  private async turn() {
    if (this.adoptHanded()) {
      return
    }
    const counted = await this.countOrMiss()
    if (counted === undefined) {
      await this.pause()
      return
    }
    const next = this.waiting.find(({ claim }) => canStart({ limit: this.limit, ...counted, kind: claim.kind }))
    if (next !== undefined) {
      await this.grant(next)
      return
    }
    this.tellPlaces()
    await this.pause()
  }

  // A claim handed to this process while it waits, as a launch hands its slot to the run session it starts, is its own.
  private adoptHanded() {
    for (const waiter of this.waiting) {
      if (this.adoptOwn(waiter.claim)) {
        this.leave(waiter)
        waiter.resolve()
        return true
      }
    }
    return false
  }

  private async countOrMiss() {
    try {
      const counted = await this.held()
      this.failures = 0
      return counted
    } catch (error) {
      this.failures += 1
      if (this.failures >= COUNT_FAILURES_TOLERATED) {
        throw error
      }
      return undefined
    }
  }

  private async grant(waiter: Waiter) {
    this.leave(waiter)
    try {
      this.releases.set(waiter.claim.name, await this.take(waiter.claim))
      waiter.resolve()
    } catch (error) {
      waiter.reject(error)
    }
  }

  private tellPlaces() {
    this.waiting.forEach((waiter, index) => {
      const place = { place: index + 1, of: this.waiting.length }
      if (waiter.told?.place !== place.place || waiter.told.of !== place.of) {
        waiter.told = place
        waiter.onQueued(place)
      }
    })
  }

  private async pause() {
    const { promise, resolve } = Promise.withResolvers<void>()
    const timer = setTimeout(resolve, this.pollMs)
    this.wake = resolve
    await promise
    clearTimeout(timer)
    this.wake = undefined
  }
}
