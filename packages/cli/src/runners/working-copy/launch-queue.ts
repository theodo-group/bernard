import { existsSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { holderOf, LockHeldError, takeLock } from '#cli/processes/lock.ts'
import type { Host } from '#cli/processes/processes.ts'
import type { FeatureSlot } from './feature-slot.ts'
import { canStart, type QueuePlace } from './workspace-slots.ts'

const LAUNCH_POLL_MS = 5000

export interface LaunchSlot {
  handOver: (pid: number) => void
  release: () => void
}

let launches = 0

const waitingIn = (dir: string): string[] => {
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.lock')) : []
  return files
    .filter((name) => {
      if (holderOf(join(dir, name)) !== undefined) {
        return true
      }
      rmSync(join(dir, name), { force: true })
      return false
    })
    .sort()
}

const tryLock = (lock: string, host: Host | undefined): (() => void) | undefined => {
  try {
    return takeLock(lock, {
      ...(host && { host }),
      refused: ({ pid }) => `process ${pid} launches a feature`,
    })
  } catch (error) {
    if (error instanceof LockHeldError) {
      return undefined
    }
    throw error
  }
}

export async function queueLaunch(
  slot: FeatureSlot,
  {
    root,
    scratch,
    onQueued,
    check,
    signal,
    pollMs = LAUNCH_POLL_MS,
    host,
  }: {
    root: string
    scratch: string
    onQueued: (place: QueuePlace) => void
    check?: (() => void) | undefined
    signal?: AbortSignal | undefined
    pollMs?: number | undefined
    host?: Host | undefined
  },
): Promise<LaunchSlot> {
  const dir = join(root, scratch, 'launches')
  launches += 1
  const mine = join(dir, `${Date.now()}-${process.pid}-${launches}.lock`)
  const leave = takeLock(mine, { refused: ({ pid }) => `process ${pid} holds the launch ${basename(mine)}` })
  let told: QueuePlace | undefined
  try {
    for (;;) {
      signal?.throwIfAborted()
      check?.()
      const waiting = waitingIn(dir)
      const place = { place: waiting.indexOf(basename(mine)) + 1, of: waiting.length }
      const unlock = place.place === 1 ? tryLock(join(root, scratch, 'launch.lock'), host) : undefined
      if (unlock !== undefined) {
        if (await takeIfFree(slot, { unlock, signal, check })) {
          const done = () => {
            slot.release()
            unlock()
            leave()
          }
          return {
            handOver: (pid) => {
              slot.handOver(pid)
              unlock()
              leave()
            },
            release: done,
          }
        }
      }
      if (told?.place !== place.place || told.of !== place.of) {
        told = place
        onQueued(place)
      }
      await pause(pollMs, undefined, signal === undefined ? {} : { signal })
    }
  } catch (error) {
    leave()
    throw error
  }
}

async function takeIfFree(
  slot: FeatureSlot,
  { unlock, signal, check }: { unlock: () => void; signal: AbortSignal | undefined; check: (() => void) | undefined },
): Promise<boolean> {
  try {
    check?.()
    if ((await slot.holding?.()) || canStart({ limit: slot.limit, ...(await slot.held()), kind: 'feature' })) {
      await slot.take()
      if (signal?.aborted) {
        slot.release()
        unlock()
        signal.throwIfAborted()
      }
      return true
    }
  } catch (error) {
    unlock()
    throw error
  }
  unlock()
  return false
}
