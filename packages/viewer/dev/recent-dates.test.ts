import { describe, expect, it } from 'vitest'
import { recentDates } from './recent-dates.ts'

const NOW = new Date('2026-12-17T12:00:00.000Z')

describe('the dates of the recorded project', () => {
  it('move by whole weeks, the latest into the last seven days, the gaps between them kept', () => {
    const recorded = '{"startedAt":"2026-11-02T10:00:00.000Z","lastActivity":"2026-11-04T09:55:00.000Z"}'
    expect(recentDates(recorded, NOW)).toBe(
      '{"startedAt":"2026-12-14T10:00:00.000Z","lastActivity":"2026-12-16T09:55:00.000Z"}',
    )
  })

  it('leave a JSON with no date as it is', () => {
    expect(recentDates('{"features":[]}', NOW)).toBe('{"features":[]}')
  })
})
