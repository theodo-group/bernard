import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { none } from './none.ts'
import { supervisedAttempt } from './supervised-attempt.ts'

async function followed({ writesAt = [], endsAt = 60_000 }: { writesAt?: number[]; endsAt?: number }) {
  const writes = [...writesAt]
  let awake = 0
  const time = {
    now: () => awake,
    pause: async (ms: number) => {
      awake += ms
    },
  }
  const attempt = supervisedAttempt(
    async () => {
      const wrote = writes[0] !== undefined && awake >= writes[0] ? `line ${writes.shift()}` : ''
      const status = awake >= endsAt ? 'ended\n0' : 'running\n'
      const stdout = `${status}\n\n${Buffer.from(wrote).toString('base64')}`
      return { code: 0, stdout, stderr: '', timedOut: false }
    },
    { scratch: 'tmp/factory', ref: anAttemptRef(), supervisor: none, supervisors: [none], time },
  )
  const { end } = await attempt.follow({ pollMs: 100, maxSilence: 2_000, onChunk: () => {} })
  return { end, after: awake }
}

describe('the silence of a followed attempt', () => {
  it('ends an attempt that writes nothing once its longest silence has passed, not before', async () => {
    expect(await followed({})).toEqual({ end: 'silent', after: 2_000 })
  })

  it('counts the silence again from each write', async () => {
    expect(await followed({ writesAt: [1_900, 3_800] })).toEqual({ end: 'silent', after: 5_800 })
  })

  it('leaves an attempt that ends within its longest silence to its own end', async () => {
    expect(await followed({ endsAt: 1_900 })).toEqual({ end: 'ended', after: 1_900 })
  })
})
