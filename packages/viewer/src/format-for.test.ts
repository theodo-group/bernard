import { AttemptId, StepId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { formatFor } from './format-for.ts'

const NOW = new Date('2026-01-01T01:00:00.000Z').getTime()

const secondsAgo = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()

const attempt = (fields: { lastActivityAt?: string; waitingOn?: { tool: string; at: string } }) => ({
  step: StepId.parse('implement'),
  attempt: 1,
  id: AttemptId.parse('w/01-implement-1'),
  startedAt: '2026-01-01T00:00:00.000Z',
  ...fields,
})

const en = formatFor('en')
const fr = formatFor('fr')

describe('formatting a run for the viewer', () => {
  it('words a duration in seconds, minutes or hours', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(en.duration({ from, to: '2026-01-01T00:00:42.000Z' }, 0)).toBe('42 s')
    expect(en.duration({ from, to: '2026-01-01T00:03:05.000Z' }, 0)).toBe('3 min 05')
    expect(en.duration({ from, to: '2026-01-01T02:07:00.000Z' }, 0)).toBe('2 h 07')
  })

  it('words a duration with the same units in French', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(fr.duration({ from, to: '2026-01-01T00:00:42.000Z' }, 0)).toBe('42 s')
    expect(fr.duration({ from, to: '2026-01-01T00:03:05.000Z' }, 0)).toBe('3 min 05')
    expect(fr.duration({ from, to: '2026-01-01T02:07:00.000Z' }, 0)).toBe('2 h 07')
  })

  it('counts a duration that goes on up to now', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(en.duration({ from, to: undefined }, new Date('2026-01-01T00:00:10.000Z').getTime())).toBe('10 s')
  })

  it('words a duration whose start is still ahead of now as 0 s', () => {
    const now = new Date('2026-01-01T00:00:05.000Z').getTime()
    expect(en.duration({ from: '2026-01-01T00:00:10.000Z', to: undefined }, now)).toBe('0 s')
  })

  it('switches unit at 60 seconds and at 3600 seconds', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(en.duration({ from, to: '2026-01-01T00:00:59.000Z' }, 0)).toBe('59 s')
    expect(en.duration({ from, to: '2026-01-01T00:01:00.000Z' }, 0)).toBe('1 min 00')
    expect(en.duration({ from, to: '2026-01-01T00:59:59.000Z' }, 0)).toBe('59 min 59')
    expect(en.duration({ from, to: '2026-01-01T01:00:00.000Z' }, 0)).toBe('1 h 00')
  })

  it('words a duration in days and hours from 24 hours', () => {
    expect(en.durationOfMs(86_399_000)).toBe('23 h 59')
    expect(en.durationOfMs(86_400_000)).toBe('1 d 0 h')
    expect(fr.durationOfMs(273_600_000)).toBe('3 j 4 h')
  })

  it('words nothing for a duration without a start', () => {
    expect(en.duration({ from: undefined, to: undefined }, 0)).toBe('')
  })

  it('words a duration given in milliseconds', () => {
    expect(en.durationOfMs(90_000)).toBe('1 min 30')
    expect(en.durationOfMs(-1000)).toBe('0 s')
  })

  it('words a cost in dollars, in the number format of the language', () => {
    expect(en.money(1.5)).toBe('$1.50')
    expect(fr.money(1.5)).toBe('1,50\u00a0$')
  })

  it('words a count of tokens in the unit that suits its size, as the language abbreviates it', () => {
    expect([842, 12_400, 999_999, 1_234_567, 106_988_000, 2_500_000_000].map(en.tokens)).toEqual([
      '842 tok',
      '12K tok',
      '1M tok',
      '1.2M tok',
      '107M tok',
      '2.5B tok',
    ])
    expect([842, 12_400, 999_999, 1_234_567, 106_988_000, 2_500_000_000].map(fr.tokens)).toEqual([
      '842 tok',
      '12\u00a0k tok',
      '1\u00a0M tok',
      '1,2\u00a0M tok',
      '107\u00a0M tok',
      '2,5\u00a0Md tok',
    ])
  })

  it('words AI credits with two decimals, in the decimal sign of the language', () => {
    expect(en.aiCredits(3.456)).toBe('3.46 AIC')
    expect(fr.aiCredits(3.456)).toBe('3,46 AIC')
  })

  it('words a rate as a percent, spaced as the language spaces it', () => {
    expect(en.percent(0.424)).toBe('42%')
    expect(fr.percent(0.424)).toBe('42 %')
  })

  it('words CPU time as a duration', () => {
    expect(en.cpuTime(90_000)).toBe('1 min 30 CPU')
    expect(fr.cpuTime(90_000)).toBe('1 min 30 CPU')
  })

  it('words memory in megabytes under a thousand of them, in gigabytes from there', () => {
    expect(en.memory(512_000_000)).toBe('512 MB')
    expect(en.memory(999_499_999)).toBe('999 MB')
    expect(en.memory(999_500_000)).toBe('1.0 GB')
    expect(en.memory(1_500_000_000)).toBe('1.5 GB')
    expect(fr.memory(1_500_000_000)).toBe('1,5 Go')
  })

  it('words a peak of memory as peak in English, pic in French', () => {
    expect(en.peakMemory(512_000_000)).toBe('peak 512 MB')
    expect(fr.peakMemory(1_500_000_000)).toBe('pic 1,5 Go')
  })

  it('words nothing for a cost, a token count, credits, CPU time or memory that is absent', () => {
    expect(en.money(undefined)).toBe('')
    expect(en.tokens(undefined)).toBe('')
    expect(en.aiCredits(undefined)).toBe('')
    expect(en.cpuTime(undefined)).toBe('')
    expect(en.memory(undefined)).toBe('')
    expect(en.peakMemory(undefined)).toBe('')
  })
})

describe('formatting a date for the viewer', () => {
  const At = new Date(2026, 10, 4, 14, 5, 9).toISOString()

  it('words the time of day in the clock of the language', () => {
    expect(formatFor('en').clock(At)).toBe('14:05:09')
    expect(formatFor('fr').clock(At)).toBe('14:05:09')
  })

  it('words a day and its minute in the date order of the language', () => {
    expect(formatFor('en').day(At)).toBe('11/4/26, 2:05 PM')
    expect(formatFor('fr').day(At)).toBe('04/11/2026 14:05')
  })

  it('words a day and its minute apart, for a sentence to join', () => {
    expect(en.dateAndTime(At)).toEqual({ date: '11/4/26', time: '2:05 PM' })
    expect(fr.dateAndTime(At)).toEqual({ date: '04/11/2026', time: '14:05' })
  })

  it('words nothing for a date that is absent', () => {
    expect(en.clock(undefined)).toBe('')
    expect(en.day(undefined)).toBe('')
  })
})

describe('wording what a live attempt last did', () => {
  it('words the tool a pending call waits on and for how long', () => {
    expect(en.activityLabel(attempt({ waitingOn: { tool: 'Bash', at: secondsAgo(240) } }), NOW)).toBe(
      'waiting on Bash · 4 min',
    )
    expect(fr.activityLabel(attempt({ waitingOn: { tool: 'Bash', at: secondsAgo(240) } }), NOW)).toBe(
      'attend Bash · 4 min',
    )
  })

  it('words the pending call over the last activity when the attempt has both', () => {
    const label = en.activityLabel(
      attempt({ lastActivityAt: secondsAgo(10), waitingOn: { tool: 'Read', at: secondsAgo(30) } }),
      NOW,
    )
    expect(label).toBe('waiting on Read · 30 s')
  })

  it('words how long ago an idle attempt last wrote', () => {
    expect(en.activityLabel(attempt({ lastActivityAt: secondsAgo(180) }), NOW)).toBe('last activity 3 min ago')
    expect(fr.activityLabel(attempt({ lastActivityAt: secondsAgo(180) }), NOW)).toBe('dernière activité il y a 3 min')
  })

  it('words nothing for an attempt with no stamped line and no pending call', () => {
    expect(en.activityLabel(attempt({}), NOW)).toBeUndefined()
  })

  it('switches unit at 60 seconds, at 3600 seconds and at 24 hours', () => {
    const idle = (seconds: number) => en.activityLabel(attempt({ lastActivityAt: secondsAgo(seconds) }), NOW)
    expect(idle(59)).toBe('last activity 59 s ago')
    expect(idle(60)).toBe('last activity 1 min ago')
    expect(idle(3599)).toBe('last activity 59 min ago')
    expect(idle(3600)).toBe('last activity 1 h ago')
    expect(idle(86_399)).toBe('last activity 23 h ago')
    expect(idle(172_800)).toBe('last activity 2 d ago')
  })

  it('words a last activity still ahead of now as 0 s', () => {
    expect(en.activityLabel(attempt({ lastActivityAt: secondsAgo(-5) }), NOW)).toBe('last activity 0 s ago')
  })
})
