import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { awakeClock } from './awake-clock.ts'

describe('the time a run was awake', () => {
  const longestGap = 30_000
  const margin = 5_000

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads 0 at its first reading', () => {
    expect(awakeClock({ longestGap }).now()).toBe(0)
  })

  it('counts in full a gap up to the longest gap of its wait and the margin', () => {
    const clock = awakeClock({ longestGap })
    clock.now()
    vi.setSystemTime(1_000_000 + longestGap + margin)
    expect(clock.now()).toBe(longestGap + margin)
  })

  it('counts nothing for a gap above the longest gap of its wait and the margin, a machine that slept', () => {
    const clock = awakeClock({ longestGap })
    clock.now()
    vi.setSystemTime(1_000_000 + 2_000)
    clock.now()
    vi.setSystemTime(1_000_000 + 2_000 + longestGap + margin + 1)
    expect(clock.now()).toBe(2_000)
  })

  it('counts nothing for a wall clock set back', () => {
    const clock = awakeClock({ longestGap })
    clock.now()
    vi.setSystemTime(1_000_000 + 5_000)
    clock.now()
    vi.setSystemTime(1_000_000 - 3_600_000)
    expect(clock.now()).toBe(5_000)
  })
})
