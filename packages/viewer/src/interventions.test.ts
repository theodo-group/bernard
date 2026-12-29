import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import type { FactoryFigures, Intervention, InterventionRow, TrendPoint } from '#viewer/shared/project.ts'
import { i18n } from './i18n/i18n.ts'
import {
  comparisonOf,
  firstPassOf,
  interventionKinds,
  interventionLabel,
  interventionOf,
  trendOf,
} from './interventions.ts'

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

const EVENTS: Intervention[] = [
  'retry',
  'allow',
  'block',
  'decisions.answered',
  'questions.answered',
  'gate.changesRequested',
]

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
    expect(firstPassOf({ ticketsClean: 9, ticketsDelivered: 11, rate: 9 / 11 }, 'en')).toEqual({
      value: '82%',
      detail: '9 of 11 tickets delivered with no one stepping in',
    })
  })

  it('words the first-pass rate and its counts in French', () => {
    expect(firstPassOf({ ticketsClean: 9, ticketsDelivered: 11, rate: 9 / 11 }, 'fr')).toEqual({
      value: '82 %',
      detail: '9 sur 11 tickets livrés sans que personne n’intervienne',
    })
  })

  it('counts a single ticket delivered in the singular, in English and in French', () => {
    expect(firstPassOf({ ticketsClean: 1, ticketsDelivered: 1, rate: 1 }, 'en').detail).toBe(
      '1 of 1 ticket delivered with no one stepping in',
    )
    expect(firstPassOf({ ticketsClean: 1, ticketsDelivered: 1, rate: 1 }, 'fr').detail).toBe(
      '1 sur 1 ticket livré sans que personne n’intervienne',
    )
  })

  it('groups the thousands of the first-pass counts as the language does', () => {
    expect(firstPassOf({ ticketsClean: 1200, ticketsDelivered: 1500, rate: 0.8 }, 'en').detail).toBe(
      '1,200 of 1,500 tickets delivered with no one stepping in',
    )
    expect(firstPassOf({ ticketsClean: 1200, ticketsDelivered: 1500, rate: 0.8 }, 'fr').detail).toBe(
      '1\u202f200 sur 1\u202f500 tickets livrés sans que personne n’intervienne',
    )
  })

  it('names each kind of human intervention in English and in French', () => {
    expect(EVENTS.map((event) => interventionLabel(event, en))).toEqual([
      'retry',
      'allowance',
      'block',
      'answers',
      'answers',
      'changes requested',
    ])
    expect(EVENTS.map((event) => interventionLabel(event, fr))).toEqual([
      'relance',
      'autorisation',
      'blocage',
      'réponses',
      'réponses',
      'changements demandés',
    ])
  })

  it('describes an intervention by its kind, its ticket and its UTC day, in the language of the page', () => {
    const row: InterventionRow = { event: 'block', ticket: TicketId.parse('02'), at: '2026-11-03T23:30:00.000Z' }
    expect(interventionOf(row, en)).toBe('block · on 02 · 2026-11-03')
    expect(interventionOf(row, fr)).toBe('blocage · sur 02 · 2026-11-03')
  })

  it('leaves the ticket out of an intervention on the feature itself', () => {
    expect(interventionOf({ event: 'retry', at: '2026-09-07T10:00:00.000Z' }, en)).toBe('retry · 2026-09-07')
  })

  it('lists the kinds of a feature’s interventions once each, in the order they came', () => {
    const rows: InterventionRow[] = [
      { event: 'gate.changesRequested', at: '2026-10-31T11:00:00.000Z' },
      { event: 'decisions.answered', at: '2026-11-01T11:00:00.000Z' },
      { event: 'questions.answered', at: '2026-11-02T11:00:00.000Z' },
      { event: 'gate.changesRequested', at: '2026-11-03T11:00:00.000Z' },
    ]
    expect(interventionKinds(rows, en)).toBe('changes requested, answers')
    expect(interventionKinds(rows, fr)).toBe('changements demandés, réponses')
  })

  it('shows no first-pass rate when no ticket is delivered', () => {
    expect(firstPassOf({ ticketsClean: 0, ticketsDelivered: 0 }, 'en')).toEqual({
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
