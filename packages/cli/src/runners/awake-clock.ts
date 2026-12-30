import { setTimeout as sleep } from 'node:timers/promises'

// Warning: a gap longer than the longest iteration of its wait, plus a margin for a busy machine, is a sleep of the
// machine, so it counts nothing.
const GAP_MARGIN = 5_000

export interface Time {
  now: () => number
  pause: (ms: number, signal: AbortSignal | undefined) => Promise<void>
}

export const MACHINE_TIME: Time = {
  now: () => Date.now(),
  pause: (ms, signal) => sleep(ms, undefined, signal === undefined ? {} : { signal }).catch(() => undefined),
}

export interface AwakeClock {
  now: () => number
}

export function awakeClock({
  longestGap,
  time = MACHINE_TIME,
}: {
  longestGap: number
  time?: Pick<Time, 'now'>
}): AwakeClock {
  let last: number | undefined
  let awake = 0
  return {
    now() {
      const current = time.now()
      if (last !== undefined) {
        const gap = current - last
        awake += gap < 0 || gap > longestGap + GAP_MARGIN ? 0 : gap
      }
      last = current
      return awake
    },
  }
}
