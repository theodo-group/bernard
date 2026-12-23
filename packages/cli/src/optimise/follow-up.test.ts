import { OptimiseFileSchema } from '@bernard/contracts/handoffs/optimise'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import type { Occurrence } from './causes.ts'
import { type Analysis, type Followed, followedEntries, followUp, type Run } from './follow-up.ts'

const KEY = 'failure:validate:acceptance-gap'
const DATE = '2026-11-10T00:00:00.000Z'

const feature = (name: string) => FeatureName.parse(name)

const weighed = { tradeoff: 'Context.', expectedGain: 'Gain.', watch: 'Watch.' }

const fields: Record<string, object> = {
  changed: { files: [], ...weighed },
  issue: { issue: { title: 'Retry a crashed session', body: 'The evidence.' }, ...weighed },
  unproven: { commit: 'a0f3398e', since: DATE, ...weighed },
  fixed: { commit: 'a0f3398e', since: DATE, watch: weighed.watch },
  none: { reason: 'cap' },
}

const entry = (key: string, action: string) => ({
  lens: 'failures',
  key,
  id: key,
  summary: 'Implement never reads the test criteria.',
  rank: 'major',
  cost: '4 attempts',
  change: 'A change.',
  action,
  ...fields[action],
})

const analysis = (name: string, file: { analysedAt: string; causes: object[] }): Analysis => ({
  feature: feature(name),
  file: OptimiseFileSchema.parse(file),
})

const gap = (name: string): Occurrence => ({
  kind: 'failure',
  step: 'validate',
  failureClass: 'acceptance-gap',
  feature: feature(name),
})

const run = (
  name: string,
  { firstAt, attempts, occurrences = [] }: { firstAt: string; attempts: number; occurrences?: Occurrence[] },
): Run => ({
  feature: feature(name),
  firstAt,
  attempts: { validate: attempts },
  occurrences,
})

const followed = (overrides: Partial<Followed> = {}): Followed => ({
  key: KEY,
  action: 'unproven',
  feature: feature('first'),
  since: DATE,
  runsSince: 0,
  ...overrides,
})

const BEFORE = '2026-11-09T00:00:00.000Z'
const AFTER = '2026-11-11T00:00:00.000Z'

describe('follow-up entries', () => {
  it('follows the latest entry of a key by analysedAt, whatever the order of the features', () => {
    const entries = followedEntries([
      analysis('a', { analysedAt: '2026-11-20T00:00:00.000Z', causes: [entry(KEY, 'unproven')] }),
      analysis('b', { analysedAt: '2026-11-18T00:00:00.000Z', causes: [entry(KEY, 'changed')] }),
    ])
    expect(entries).toEqual([{ key: KEY, action: 'unproven', feature: 'a', since: DATE, runsSince: 0 }])
  })

  it('follows the entry of the later feature when two share their analysedAt', () => {
    const entries = followedEntries([
      analysis('a', { analysedAt: '2026-11-20T00:00:00.000Z', causes: [entry(KEY, 'unproven')] }),
      analysis('b', { analysedAt: '2026-11-20T00:00:00.000Z', causes: [entry(KEY, 'changed')] }),
    ])
    expect(entries.map(({ feature, action }) => [feature, action])).toEqual([['b', 'changed']])
  })

  it.each(['fixed', 'none', 'issue'])('ends the follow-up of a key whose latest entry is %s', (action) => {
    expect(
      followedEntries([
        analysis('a', { analysedAt: '2026-11-18T00:00:00.000Z', causes: [entry(KEY, 'changed')] }),
        analysis('b', { analysedAt: '2026-11-20T00:00:00.000Z', causes: [entry(KEY, action)] }),
      ]),
    ).toEqual([])
  })

  it('counts the distinct optimise runs after the entry', () => {
    const [first] = followedEntries([
      analysis('a', { analysedAt: '2026-11-18T00:00:00.000Z', causes: [entry(KEY, 'changed')] }),
      analysis('b', { analysedAt: '2026-11-19T00:00:00.000Z', causes: [] }),
      analysis('c', { analysedAt: '2026-11-19T00:00:00.000Z', causes: [] }),
      analysis('d', { analysedAt: '2026-11-21T00:00:00.000Z', causes: [] }),
      analysis('e', { analysedAt: '2026-11-17T00:00:00.000Z', causes: [] }),
    ])
    expect(first?.runsSince).toBe(2)
  })
})

describe('follow-up verdicts', () => {
  it('counts only the features whose first record line is after the date', () => {
    const result = followUp(followed(), {
      date: DATE,
      runs: [
        run('before', { firstAt: BEFORE, attempts: 5, occurrences: [gap('before')] }),
        run('after', { firstAt: AFTER, attempts: 2 }),
        run('on', { firstAt: DATE, attempts: 4, occurrences: [gap('on')] }),
      ],
    })
    expect(result).toEqual({
      key: KEY,
      action: 'unproven',
      date: DATE,
      attempts: 2,
      occurrences: 0,
      runsSince: 0,
      verdict: 'pending',
    })
  })

  it('resolves a cause after 3 attempts of its step and none failed by it', () => {
    const result = followUp(followed(), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 2 }), run('two', { firstAt: AFTER, attempts: 1 })],
    })
    expect(result).toMatchObject({ attempts: 3, occurrences: 0, verdict: 'resolved' })
  })

  it('keeps a cause pending after 2 attempts of its step', () => {
    const result = followUp(followed({ runsSince: 2 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 2 })],
    })
    expect(result).toMatchObject({ attempts: 2, verdict: 'pending' })
  })

  it('reports a cause recurred when it failed an attempt after the date, though 3 attempts ran', () => {
    const result = followUp(followed({ runsSince: 3 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 4, occurrences: [gap('one'), gap('one')] })],
    })
    expect(result).toMatchObject({ attempts: 4, occurrences: 2, verdict: 'recurred' })
  })

  it('reports a cause recurred rather than expired when it failed below 3 attempts at the 3rd optimise run', () => {
    const result = followUp(followed({ runsSince: 3 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 2, occurrences: [gap('one')] })],
    })
    expect(result).toMatchObject({ attempts: 2, occurrences: 1, verdict: 'recurred' })
  })

  it('expires a cause still below 3 attempts at the 3rd optimise run after its entry', () => {
    const result = followUp(followed({ runsSince: 3 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 2 })],
    })
    expect(result).toMatchObject({ attempts: 2, verdict: 'expired' })
  })

  it('resolves rather than expires a cause with 3 attempts at the 3rd optimise run', () => {
    const result = followUp(followed({ runsSince: 3 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 3 })],
    })
    expect(result.verdict).toBe('resolved')
  })

  it('never resolves a usage key, whatever the attempts of its step', () => {
    const result = followUp(followed({ key: 'usage:validate' }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 9 })],
    })
    expect(result).toMatchObject({ attempts: 9, occurrences: 0, verdict: 'pending' })
  })

  it('expires a usage key at the 3rd optimise run, whatever the attempts of its step', () => {
    const occurrence: Occurrence = { kind: 'crash', step: 'validate', feature: feature('one') }
    const result = followUp(followed({ key: 'usage:validate', runsSince: 3 }), {
      date: DATE,
      runs: [run('one', { firstAt: AFTER, attempts: 9, occurrences: [occurrence, gap('one')] })],
    })
    expect(result).toMatchObject({ occurrences: 0, verdict: 'expired' })
  })
})
