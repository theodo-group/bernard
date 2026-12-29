import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatMinute, formatSecond } from './time.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a date as the CLI shows it', () => {
  it('is the local time of Paris to the minute, under TZ=Europe/Paris', () => {
    vi.stubEnv('TZ', 'Europe/Paris')

    expect(formatMinute(new Date('2026-12-23T13:05:42Z'))).toBe('2026-12-23 14:05')
  })

  it('is the local time of New York to the minute, under TZ=America/New_York', () => {
    vi.stubEnv('TZ', 'America/New_York')

    expect(formatMinute(new Date('2026-12-23T19:05:42Z'))).toBe('2026-12-23 14:05')
  })

  it('takes the local date, already the next day where the zone is ahead of UTC', () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati')

    expect(formatMinute(new Date('2026-12-22T10:05:00Z'))).toBe('2026-12-23 00:05')
  })

  it('pads the month, the day, the hour and the minute to two digits', () => {
    vi.stubEnv('TZ', 'UTC')

    expect(formatMinute(new Date('2026-01-05T03:07:00Z'))).toBe('2026-01-05 03:07')
  })

  it('keeps the seconds, padded to two digits, in the session log line', () => {
    vi.stubEnv('TZ', 'Europe/Paris')

    expect(formatSecond(new Date('2026-12-23T13:05:09Z'))).toBe('2026-12-23 14:05:09')
  })
})
