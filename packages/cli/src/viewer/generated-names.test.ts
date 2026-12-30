import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { NameReservations } from './generated-names.ts'

const NAME = FeatureName.parse('nightly-2026-12-23')
const OTHER = FeatureName.parse('nightly-2026-12-23-2')

describe('the names a generated pipeline reserves', () => {
  it('holds a name from its generation until it is released', async () => {
    const reservations = new NameReservations()

    await reservations.reserve(async () => NAME)
    expect(reservations.has(NAME)).toBe(true)
    reservations.release(NAME)

    expect(reservations.has(NAME)).toBe(false)
  })

  it('starts generating a second name only once the first generation has ended', async () => {
    const reservations = new NameReservations()
    const order: string[] = []
    let finishFirst: (name: FeatureName) => void = () => undefined

    const first = reservations.reserve(() => {
      order.push('first')
      return new Promise<FeatureName>((resolve) => {
        finishFirst = resolve
      })
    })
    const second = reservations.reserve(async () => {
      order.push('second')
      return OTHER
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(order).toEqual(['first'])
    finishFirst(NAME)
    expect(await first).toBe(NAME)
    expect(await second).toBe(OTHER)
    expect(order).toEqual(['first', 'second'])
  })

  it('still generates the next name after a generation that failed', async () => {
    const reservations = new NameReservations()

    const failed = reservations.reserve(async () => {
      throw new Error('no records')
    })
    const next = reservations.reserve(async () => NAME)

    await expect(failed).rejects.toThrow('no records')
    expect(await next).toBe(NAME)
    expect(reservations.has(NAME)).toBe(true)
  })
})
