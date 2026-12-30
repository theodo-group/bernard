import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushed } from './flush.ts'

describe('the flush of the last spans', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is given up after 5 s, saying so', async () => {
    const said: string[] = []

    const flush = flushed({ close: () => new Promise(() => {}) }, (line) => said.push(line))
    await vi.advanceTimersByTimeAsync(4_999)
    expect(said).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await flush

    expect(said).toEqual(["the run's last spans did not reach the backend within 5 s: some may be missing there"])
  })

  it('leaves no timer, and says nothing, once it is over', async () => {
    const said: string[] = []

    await flushed({ close: async () => {} }, (line) => said.push(line))

    expect(vi.getTimerCount()).toBe(0)
    expect(said).toEqual([])
  })
})
