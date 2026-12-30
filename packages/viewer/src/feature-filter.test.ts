import { FeatureName } from '@bernard/contracts/ids'
import type { FeatureSummary } from '@bernard/telemetry/runs/features'
import { describe, expect, it } from 'vitest'
import { type FeatureFilter, homeFeatures, runStarterLabel, startedByLabel, startersOf } from './feature-filter.ts'
import { i18n } from './i18n/i18n.ts'

const at = '2026-01-01T00:00:00.000Z'

const feature = (
  name: string,
  { startedBy, status = 'done' }: { startedBy: string[]; status?: 'done' | 'running' },
): FeatureSummary => ({
  feature: FeatureName.parse(name),
  latest: {
    id: name,
    feature: FeatureName.parse(name),
    command: 'run',
    pid: 1,
    pipelineName: 'default',
    status,
    startedAt: at,
    updatedAt: at,
    actors: [],
    steps: [],
    tickets: [],
  },
  runs: startedBy.length,
  startedBy,
  steps: [],
  tickets: [],
})

const names = (features: FeatureSummary[]) => features.map(({ feature }) => feature)

const kept = (features: FeatureSummary[], filter: FeatureFilter) => homeFeatures(features, filter).recent

const aliceThenBob = feature('invoices', { startedBy: ['Alice', 'Bob'] })
const carol = feature('payroll', { startedBy: ['Carol'] })
const unknown = feature('expenses', { startedBy: [] })

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

describe('filtering the features by who started their runs', () => {
  it('keeps every feature under All, one with no name included', () => {
    expect(names(kept([aliceThenBob, carol, unknown], { user: 'Bob' }))).toEqual(['invoices', 'payroll', 'expenses'])
  })

  it('keeps under My runs a feature the user ran last, after someone else', () => {
    expect(names(kept([aliceThenBob, carol, unknown], { mine: true, user: 'Bob' }))).toEqual(['invoices'])
  })

  it('keeps under My runs a feature the user ran first, before someone else', () => {
    expect(names(kept([aliceThenBob, carol, unknown], { mine: true, user: 'Alice' }))).toEqual(['invoices'])
  })

  it('keeps for a name the features that person ran, first or last', () => {
    expect(names(kept([aliceThenBob, carol, unknown], { by: 'Alice' }))).toEqual(['invoices'])
    expect(names(kept([aliceThenBob, carol, unknown], { by: 'Carol' }))).toEqual(['payroll'])
    expect(names(kept([aliceThenBob, carol, unknown], { by: 'Bob' }))).toEqual(['invoices'])
  })

  it('applies My runs and a name together', () => {
    const bobAndCarol = feature('leaves', { startedBy: ['Bob', 'Carol'] })
    const features = [aliceThenBob, carol, bobAndCarol, unknown]
    expect(names(kept(features, { mine: true, by: 'Carol', user: 'Bob' }))).toEqual(['leaves'])
  })

  it('drops a feature with no name from My runs and from a name', () => {
    expect(kept([unknown], { mine: true, user: 'Bob' })).toEqual([])
    expect(kept([unknown], { by: 'Bob' })).toEqual([])
  })

  it('keeps nothing under My runs when the viewer has no user', () => {
    expect(kept([aliceThenBob, carol], { mine: true })).toEqual([])
  })

  it('keeps nothing for a name nobody ran', () => {
    expect(kept([aliceThenBob, carol], { by: 'Dave' })).toEqual([])
  })
})

describe('the home lists once filtered', () => {
  const recent = [
    feature('f-01', { startedBy: ['Alice'] }),
    ...Array.from({ length: 11 }, (_, index) =>
      feature(`f-${String(index + 2).padStart(2, '0')}`, { startedBy: ['Alice', 'Bob'] }),
    ),
  ]

  it('shows the latest ten of the features kept, the limit applied after the filter', () => {
    expect(names(homeFeatures(recent, { mine: true, user: 'Bob' }).recent)).toEqual([
      'f-02',
      'f-03',
      'f-04',
      'f-05',
      'f-06',
      'f-07',
      'f-08',
      'f-09',
      'f-10',
      'f-11',
    ])
  })

  it('filters the live features too', () => {
    const live = [
      feature('live-alice', { startedBy: ['Alice'], status: 'running' }),
      feature('live-bob', { startedBy: ['Bob'], status: 'running' }),
    ]
    const home = homeFeatures([...live, ...recent], { mine: true, user: 'Bob' })
    expect(names(home.live)).toEqual(['live-bob'])
  })
})

describe('the names to filter on', () => {
  it('lists each name once, sorted, with no entry for the features with no name', () => {
    expect(startersOf([carol, aliceThenBob, feature('leaves', { startedBy: ['Bob', 'Carol'] }), unknown])).toEqual([
      'Alice',
      'Bob',
      'Carol',
    ])
  })

  it('lists no name when no run has one', () => {
    expect(startersOf([unknown])).toEqual([])
  })
})

describe('who started the runs, as the viewer shows it', () => {
  it('names the people who ran a feature, comma-separated, in their order', () => {
    expect(startedByLabel(['Bob', 'Alice'], en)).toBe('Bob, Alice')
  })

  it('says unknown for a feature with no name, in the language of the page', () => {
    expect(startedByLabel([], en)).toBe('unknown')
    expect(startedByLabel([], fr)).toBe('inconnu')
  })

  it('names who started a run in the run selector', () => {
    expect(runStarterLabel({ startedBy: 'Alice' }, en)).toBe('Alice')
  })

  it('says unknown in the run selector for a run with no name, in the language of the page', () => {
    expect(runStarterLabel({}, en)).toBe('unknown')
    expect(runStarterLabel({}, fr)).toBe('inconnu')
  })
})
