// Warning: a gap longer than the longest iteration of its wait, plus a margin for a busy machine, is a sleep of the
// machine, so it counts nothing.
const GAP_MARGIN = 5_000

export interface AwakeClock {
  now: () => number
}

export function awakeClock({ longestGap }: { longestGap: number }): AwakeClock {
  let last: number | undefined
  let awake = 0
  return {
    now() {
      const current = Date.now()
      if (last !== undefined) {
        const gap = current - last
        awake += gap < 0 || gap > longestGap + GAP_MARGIN ? 0 : gap
      }
      last = current
      return awake
    },
  }
}
