import { describe, expect, it } from 'vitest'
import { idle, untilInMemory, waiting, withSignal } from './waits.ts'

const hanging = (wait: () => Promise<void>) => {
  const test = new AbortController()
  const timeout = new Error('Test timed out')
  const ended = withSignal(test.signal, wait)
  return { timeout, timesOut: () => test.abort(timeout), ended }
}

describe('a wait of a test that times out', () => {
  it('says what the wait was for, in the error of its own test only', async () => {
    const calls: string[] = []
    const one = hanging(() => untilInMemory(() => calls.length === 2))
    const other = hanging(() => untilInMemory(() => calls.length === 1))

    one.timesOut()
    await expect(one.ended).rejects.toBe(one.timeout)
    calls.push('build')
    await other.ended

    expect(one.timeout.message).toBe('Test timed out\nIt was waiting for () => calls.length === 2')
    expect(other.timeout.message).toBe('Test timed out')
  })

  it('leaves the error of the test alone once the wait is over', async () => {
    const test = hanging(() => untilInMemory(() => true))
    await test.ended
    await idle()

    test.timesOut()

    expect(test.timeout.message).toBe('Test timed out')
  })

  it('says why when what it waited for cannot be described', async () => {
    const test = hanging(() =>
      waiting(
        () => {
          throw new Error('no tmux server')
        },
        () => new Promise(() => {}),
      ),
    )
    test.ended.catch(() => undefined)

    test.timesOut()

    expect(test.timeout.message).toContain('Error: no tmux server')
  })

  it('refuses to wait again, without a check', async () => {
    let checks = 0
    const test = hanging(async () => {
      await untilInMemory(() => false).catch(() => undefined)
      await untilInMemory(() => ++checks > 0)
    })

    test.timesOut()

    await expect(test.ended).rejects.toBe(test.timeout)
    expect(checks).toBe(0)
  })
})
