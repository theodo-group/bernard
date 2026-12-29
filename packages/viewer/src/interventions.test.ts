import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import type { FactoryFigures, TrendPoint } from '#viewer/shared/project.ts'
import { formatFor } from './format-for.ts'
import { comparisonOf, firstPassOf, trendOf } from './interventions.ts'

const payroll = FeatureName.parse('payroll-export')
const invoices = FeatureName.parse('invoice-export')

const point = (period: string, fields: Omit<TrendPoint, 'period'>): TrendPoint => ({ period, ...fields })

const factory = (
  version: string,
  { interventions, ticketsClean }: { interventions: number; ticketsClean: number },
): FactoryFigures => ({
  version,
  firstRun: '2026-10-01T09:00:00.000Z',
  interventions,
  features: 2,
  tickets: 4,
  firstPass: { ticketsClean, ticketsDelivered: 4, rate: ticketsClean / 4 },
})

describe('the human interventions on the project page', () => {
  it('shows the first-pass rate as a share of the tickets delivered and its counts', () => {
    expect(firstPassOf({ ticketsClean: 9, ticketsDelivered: 11, rate: 9 / 11 }, formatFor('en'))).toEqual({
      value: '82%',
      detail: '9 of 11 tickets delivered with no one stepping in',
    })
  })

  it('words the first-pass rate in the language of the format it is given', () => {
    expect(firstPassOf({ ticketsClean: 9, ticketsDelivered: 11, rate: 9 / 11 }, formatFor('fr')).value).toBe('82 %')
  })

  it('shows no first-pass rate when no ticket is delivered', () => {
    expect(firstPassOf({ ticketsClean: 0, ticketsDelivered: 0 }, formatFor('en'))).toEqual({
      value: '–',
      detail: '0 of 0 tickets delivered with no one stepping in',
    })
  })

  it('sums the trend of each period over its steps and use cases, the oldest period first', () => {
    expect(
      trendOf([
        point('2026-W44', { feature: payroll, interventions: 1, step: 'implement' }),
        point('2026-W40', { feature: invoices, interventions: 2 }),
        point('2026-W44', { feature: invoices, interventions: 3, step: 'validate' }),
        point('2026-W40', { feature: payroll, interventions: 1, step: 'implement' }),
      ]),
    ).toEqual([
      { period: '2026-W40', interventions: 3 },
      { period: '2026-W44', interventions: 4 },
    ])
  })

  it('draws no trend when no intervention is counted', () => {
    expect(trendOf([])).toEqual([])
  })

  it('compares a factory version with the version it followed', () => {
    const first = factory('0.1.0 a1b2c3d', { interventions: 6, ticketsClean: 1 })
    const second = factory('0.2.0 e4f5a6b', { interventions: 3, ticketsClean: 2 })
    const third = factory('0.3.0', { interventions: 1, ticketsClean: 4 })
    expect(comparisonOf([first, second, third], '0.2.0 e4f5a6b')).toEqual({ before: first, after: second })
  })

  it('compares the first factory version with nothing before it', () => {
    const first = factory('unknown', { interventions: 6, ticketsClean: 1 })
    expect(comparisonOf([first, factory('0.2.0', { interventions: 3, ticketsClean: 2 })], 'unknown')).toEqual({
      before: undefined,
      after: first,
    })
  })

  it('compares nothing for a factory version the figures no longer hold', () => {
    expect(comparisonOf([factory('0.2.0', { interventions: 3, ticketsClean: 2 })], '0.1.0')).toBeUndefined()
  })
})
