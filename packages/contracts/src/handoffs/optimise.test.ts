import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { OPTIMISE_HANDOFF, OptimiseFileSchema } from './optimise.ts'

const handoff = z.strictObject(OPTIMISE_HANDOFF)

const cause = (key: string, rank: 'major' | 'minor') => ({
  lens: 'failures',
  key,
  id: key.replaceAll(':', '-'),
  rank,
  cost: '4 attempts, 2 features',
  change: 'Names the test criteria in the context sources.',
})

const weighed = {
  tradeoff: '120 words more in each session.',
  expectedGain: 'Fewer review rounds.',
  watch: 'The cause stays before the merge.',
}

const awaited = { commit: 'a0f3398e', since: '2026-11-20T09:00:00.000Z' }

const changed = (key: string) => ({
  ...cause(key, 'major'),
  action: 'changed',
  files: ['.factory/slots/context.sources.md'],
  ...weighed,
})

const shapes = {
  changed: changed('failure:validate:acceptance-gap'),
  issue: {
    ...cause('crash:implement', 'major'),
    action: 'issue',
    issue: { title: 'Retry a crashed session' },
    ...weighed,
  },
  fixed: { ...cause('failure:implement:checks-red', 'major'), action: 'fixed', ...awaited, watch: weighed.watch },
  unproven: { ...cause('exhausted:validate', 'major'), action: 'unproven', ...awaited, ...weighed },
  'none for a minor cause': { ...cause('crash:validate', 'minor'), action: 'none', reason: 'minor' },
  'none for an expired major cause': { ...cause('crash:review', 'major'), action: 'none', reason: 'expired' },
}

const parses = (causes: object[]) => handoff.safeParse({ summary: 'Ranked 2 causes.', causes }).success

describe('optimise handoff', () => {
  it.each(Object.entries(shapes))('accepts a cause ending %s', (_, entry) => {
    expect(parses([entry])).toBe(true)
  })

  it('accepts a major cause ending none past the cap of 3 changes', () => {
    const past = { ...cause('changes-requested:validate', 'major'), action: 'none', reason: 'cap' }
    expect(parses([changed('a'), changed('b'), changed('c'), past])).toBe(true)
  })

  it('rejects a major cause ending none past the cap with only 2 changes before it', () => {
    const early = { ...cause('changes-requested:validate', 'major'), action: 'none', reason: 'cap' }
    expect(parses([changed('a'), changed('b'), early, changed('c')])).toBe(false)
  })

  it('rejects a major cause ending none for being minor', () => {
    expect(parses([{ ...cause('crash:validate', 'major'), action: 'none', reason: 'minor' }])).toBe(false)
  })

  it('rejects a cause ending none without a reason', () => {
    expect(parses([{ ...cause('crash:validate', 'minor'), action: 'none' }])).toBe(false)
  })

  it.each(['fixed', 'unproven'] as const)('rejects a cause ending %s without its commit or its date', (action) => {
    const { commit, since, ...rest } = shapes[action]
    expect(parses([{ ...rest, since }])).toBe(false)
    expect(parses([{ ...rest, commit }])).toBe(false)
  })

  it('rejects a since that is a date without a time', () => {
    expect(parses([{ ...shapes.unproven, since: '2026-11-20' }])).toBe(false)
  })

  it('rejects a cause without a rank', () => {
    const { rank: _, ...unranked } = shapes.changed
    expect(parses([unranked])).toBe(false)
  })

  it('rejects a cause without a key', () => {
    const { key: _, ...unkeyed } = shapes.changed
    expect(parses([unkeyed])).toBe(false)
  })
})

describe('optimise.json', () => {
  const entry = { ...shapes.unproven, summary: 'Implement never reads the test criteria.' }

  it('accepts a file of keyed causes with the issue drafted in full', () => {
    const drafted = {
      ...shapes.issue,
      summary: 'A crashed session is never retried.',
      issue: { title: 'Retry a crashed session', body: 'The evidence.' },
    }
    expect(
      OptimiseFileSchema.safeParse({ analysedAt: '2026-11-21T10:00:00.000Z', causes: [entry, drafted] }).success,
    ).toBe(true)
  })

  it('rejects the old format, a cause carrying step and failureClass and no key', () => {
    const { key: _, ...old } = entry
    const file = {
      analysedAt: '2026-11-21T10:00:00.000Z',
      causes: [{ ...old, step: 'implement', failureClass: 'checks-red' }],
    }
    expect(OptimiseFileSchema.safeParse(file).success).toBe(false)
  })
})
