import { AttemptId, StepId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { activityLabel, actorName, duration, durationOfMs, money, tokens } from './format.ts'

const NOW = new Date('2026-01-01T01:00:00.000Z').getTime()

const secondsAgo = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()

const attempt = (fields: { lastActivityAt?: string; waitingOn?: { tool: string; at: string } }) => ({
  step: StepId.parse('implement'),
  attempt: 1,
  id: AttemptId.parse('w/01-implement-1'),
  startedAt: '2026-01-01T00:00:00.000Z',
  ...fields,
})

describe('formatting a run for the viewer', () => {
  it('words a duration in seconds, minutes or hours', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(duration({ from, to: '2026-01-01T00:00:42.000Z' }, 0)).toBe('42 s')
    expect(duration({ from, to: '2026-01-01T00:03:05.000Z' }, 0)).toBe('3 min 05')
    expect(duration({ from, to: '2026-01-01T02:07:00.000Z' }, 0)).toBe('2 h 07')
  })

  it('counts a duration that goes on up to now', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(duration({ from, to: undefined }, new Date('2026-01-01T00:00:10.000Z').getTime())).toBe('10 s')
  })

  it('words a duration whose start is still ahead of now as 0 s', () => {
    const now = new Date('2026-01-01T00:00:05.000Z').getTime()
    expect(duration({ from: '2026-01-01T00:00:10.000Z', to: undefined }, now)).toBe('0 s')
  })

  it('switches unit at 60 seconds and at 3600 seconds', () => {
    const from = '2026-01-01T00:00:00.000Z'
    expect(duration({ from, to: '2026-01-01T00:00:59.000Z' }, 0)).toBe('59 s')
    expect(duration({ from, to: '2026-01-01T00:01:00.000Z' }, 0)).toBe('1 min 00')
    expect(duration({ from, to: '2026-01-01T00:59:59.000Z' }, 0)).toBe('59 min 59')
    expect(duration({ from, to: '2026-01-01T01:00:00.000Z' }, 0)).toBe('1 h 00')
  })

  it('words nothing for a duration without a start', () => {
    expect(duration({ from: undefined, to: undefined }, 0)).toBe('')
  })

  it('words a duration given in milliseconds', () => {
    expect(durationOfMs(90_000)).toBe('1 min 30')
  })

  it('words a cost in dollars and a count of tokens in thousands', () => {
    expect(money(1.5)).toBe('$1.50')
    expect(tokens(12_400)).toBe('12k tok')
  })

  it('words nothing for a cost or a token count that is absent', () => {
    expect(money(undefined)).toBe('')
    expect(tokens(undefined)).toBe('')
  })
})

describe('wording what a live attempt last did', () => {
  it('words the tool a pending call waits on and for how long', () => {
    expect(activityLabel(attempt({ waitingOn: { tool: 'Bash', at: secondsAgo(240) } }), NOW)).toBe(
      'attend Bash · 4 min',
    )
  })

  it('words the pending call over the last activity when the attempt has both', () => {
    const label = activityLabel(
      attempt({ lastActivityAt: secondsAgo(10), waitingOn: { tool: 'Read', at: secondsAgo(30) } }),
      NOW,
    )
    expect(label).toBe('attend Read · 30 s')
  })

  it('words how long ago an idle attempt last wrote', () => {
    expect(activityLabel(attempt({ lastActivityAt: secondsAgo(180) }), NOW)).toBe('dernière activité il y a 3 min')
  })

  it('words nothing for an attempt with no stamped line and no pending call', () => {
    expect(activityLabel(attempt({}), NOW)).toBeUndefined()
  })

  it('switches unit at 60 seconds and at 3600 seconds', () => {
    const idle = (seconds: number) => activityLabel(attempt({ lastActivityAt: secondsAgo(seconds) }), NOW)
    expect(idle(59)).toBe('dernière activité il y a 59 s')
    expect(idle(60)).toBe('dernière activité il y a 1 min')
    expect(idle(3599)).toBe('dernière activité il y a 59 min')
    expect(idle(3600)).toBe('dernière activité il y a 1 h')
  })

  it('words a last activity still ahead of now as 0 s', () => {
    expect(activityLabel(attempt({ lastActivityAt: secondsAgo(-5) }), NOW)).toBe('dernière activité il y a 0 s')
  })
})

describe("an actor's name in the viewer", () => {
  it.each([
    ['ticket-01', '01'],
    ['ticket-Not Kebab', 'Not Kebab'],
    ['feature', 'feature'],
    ['runStep', 'runStep'],
  ])('names %s as %s', (actor, name) => {
    expect(actorName(actor)).toBe(name)
  })
})
