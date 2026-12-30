import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { onTestFinished } from 'vitest'
import type { Host } from '#cli/processes/processes.ts'
import type { FeatureSlot } from '#cli/runners/working-copy/feature-slot.ts'
import type { queueLaunch } from '#cli/runners/working-copy/launch-queue.ts'
import type { QueuePlace } from '#cli/runners/working-copy/workspace-slots.ts'

export const SCRATCH = 'tmp/factory'

export function launchQueue(queue: typeof queueLaunch, { limit = 2 }: { limit?: number } = {}) {
  const root = tempFolder('launch-queue-')
  let held = 0
  let most = 0
  const handed: number[] = []
  function slotOf(overrides: Partial<FeatureSlot> = {}): FeatureSlot {
    return {
      limit,
      held: async () => ({ features: held, total: held }),
      holding: async () => false,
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
    const taken = queue(slot, {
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
