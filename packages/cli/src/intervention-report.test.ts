import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { FeatureRow, InterventionRow } from '@bernard/viewer/shared/project'
import { describe, expect, it } from 'vitest'
import { interventionReport } from './intervention-report.ts'

const T01 = TicketId.parse('01')
const T02 = TicketId.parse('02')
const T03 = TicketId.parse('03')

const AT = '2026-11-04T10:00:00.000Z'

function featureRow(name: string, override: Partial<FeatureRow> = {}): FeatureRow {
  return {
    feature: FeatureName.parse(name),
    state: 'done',
    startedAt: '2026-11-02T09:00:00.000Z',
    lastActivity: '2026-11-06T09:00:00.000Z',
    attempts: 3,
    durationMs: 0,
    ticketsDone: 0,
    ticketsTotal: 0,
    delivered: [],
    interventions: [],
    ...override,
  }
}

const on = (step: string | undefined, extra: Partial<InterventionRow> = {}): InterventionRow => ({
  event: 'retry',
  ...(step !== undefined && { step }),
  at: AT,
  ...extra,
})

const delivering = (...tickets: TicketId[]) => ({
  delivered: tickets,
  ticketsDone: tickets.length,
  ticketsTotal: tickets.length,
})

describe('interventionReport', () => {
  it('counts the interventions on each step, and those of records with no step under the unknown step', () => {
    const rows = [
      featureRow('invoices', { interventions: [on('implement'), on('implement'), on(undefined)] }),
      featureRow('payroll', { interventions: [on('plan'), on('implement', { event: 'allow' })] }),
    ]
    expect(interventionReport(rows, {}).byStep).toEqual({ steps: { implement: 3, plan: 1 }, unknown: 1 })
  })

  it('lists each intervention on the steps kept, the latest first, with its feature and the factory it ran', () => {
    const rows = [
      featureRow('invoices', {
        trackerKey: 'DATA-14',
        title: 'Export the invoices',
        factory: { version: '0.4.0', overlay: '0123456789abcdef0123456789abcdef01234567' },
        interventions: [
          on('implement', { ticket: T01, at: '2026-11-03T10:00:00.000Z' }),
          on('validate', { event: 'block', at: '2026-11-04T10:00:00.000Z' }),
        ],
      }),
      featureRow('payroll', { interventions: [on('implement', { at: '2026-11-05T10:00:00.000Z' })] }),
    ]
    expect(interventionReport(rows, { steps: ['implement'] }).list).toEqual([
      { event: 'retry', step: 'implement', at: '2026-11-05T10:00:00.000Z', feature: 'payroll', version: 'unknown' },
      {
        event: 'retry',
        step: 'implement',
        ticket: T01,
        at: '2026-11-03T10:00:00.000Z',
        feature: 'invoices',
        trackerKey: 'DATA-14',
        title: 'Export the invoices',
        version: '0.4.0 0123456',
      },
    ])
  })

  it('counts nothing for features no human stepped into', () => {
    expect(interventionReport([featureRow('invoices')], {}).byStep).toEqual({ steps: {}, unknown: 0 })
  })

  it('gives each feature a row of the matrix, by its tracker key and title, or its name when it has none', () => {
    const rows = [
      featureRow('invoices', {
        trackerKey: 'DATA-14',
        title: 'Export the invoices',
        interventions: [on('implement'), on('implement'), on('validate', { event: 'gate.changesRequested' })],
      }),
      featureRow('payroll', { interventions: [on(undefined)] }),
      featureRow('quiet'),
    ]
    expect(interventionReport(rows, {}).matrix).toEqual({
      steps: ['implement', 'validate'],
      rows: [
        {
          feature: 'invoices',
          trackerKey: 'DATA-14',
          title: 'Export the invoices',
          cells: { steps: { implement: 2, validate: 1 }, unknown: 0 },
        },
        { feature: 'payroll', cells: { steps: { implement: 0, validate: 0 }, unknown: 1 } },
        { feature: 'quiet', cells: { steps: { implement: 0, validate: 0 }, unknown: 0 } },
      ],
    })
  })

  it('buckets the trend by ISO week, the days of a week across a new year in the week of its Thursday', () => {
    const rows = [
      featureRow('invoices', {
        interventions: [
          on('implement', { at: '2026-12-27T23:00:00.000Z' }),
          on('implement', { at: '2026-12-28T08:00:00.000Z' }),
          on('implement', { at: '2027-01-01T08:00:00.000Z' }),
          on('implement', { at: '2027-01-04T08:00:00.000Z' }),
        ],
      }),
    ]
    expect(interventionReport(rows, {}).trend.week).toEqual([
      { period: '2026-W52', feature: 'invoices', step: 'implement', interventions: 1 },
      { period: '2026-W53', feature: 'invoices', step: 'implement', interventions: 2 },
      { period: '2027-W01', feature: 'invoices', step: 'implement', interventions: 1 },
    ])
  })

  it('gives the interventions with no step a trend point of their own, without a step', () => {
    const rows = [
      featureRow('invoices', {
        interventions: [
          on('implement', { at: '2026-11-04T08:00:00.000Z' }),
          on(undefined, { at: '2026-11-05T08:00:00.000Z' }),
        ],
      }),
    ]
    expect(interventionReport(rows, {}).trend.month).toEqual([
      { period: '2026-11', feature: 'invoices', interventions: 1 },
      { period: '2026-11', feature: 'invoices', step: 'implement', interventions: 1 },
    ])
  })

  it('counts the interventions on a step named like an Object.prototype member', () => {
    const rows = [featureRow('invoices', { interventions: [on('constructor'), on('constructor')] })]
    const report = interventionReport(rows, {})
    expect(report.byStep).toEqual({ steps: { constructor: 2 }, unknown: 0 })
    expect(report.matrix.rows[0]?.cells).toEqual({ steps: { constructor: 2 }, unknown: 0 })
  })

  it('buckets the trend by month, by feature and by step', () => {
    const rows = [
      featureRow('invoices', {
        interventions: [
          on('implement', { at: '2026-12-27T23:00:00.000Z' }),
          on('validate', { at: '2026-12-31T23:59:59.000Z' }),
          on('implement', { at: '2027-01-01T00:00:00.000Z' }),
        ],
      }),
      featureRow('payroll', { interventions: [on('implement', { at: '2026-12-03T10:00:00.000Z' })] }),
    ]
    expect(interventionReport(rows, {}).trend.month).toEqual([
      { period: '2026-12', feature: 'invoices', step: 'implement', interventions: 1 },
      { period: '2026-12', feature: 'invoices', step: 'validate', interventions: 1 },
      { period: '2026-12', feature: 'payroll', step: 'implement', interventions: 1 },
      { period: '2027-01', feature: 'invoices', step: 'implement', interventions: 1 },
    ])
  })

  it('keeps the features started within the period, its both ends included', () => {
    const rows = [
      featureRow('early', { startedAt: '2026-10-31T23:59:00.000Z', interventions: [on('plan')] }),
      featureRow('first', { startedAt: '2026-11-01T00:00:00.000Z', interventions: [on('implement')] }),
      featureRow('last', { startedAt: '2026-11-30T23:59:00.000Z', interventions: [on('validate')] }),
      featureRow('late', { startedAt: '2026-12-01T00:00:00.000Z', interventions: [on('plan')] }),
    ]
    const report = interventionReport(rows, { from: '2026-11-01', to: '2026-11-30' })
    expect(report.trend.month.map(({ feature }) => feature)).toEqual(['first', 'last'])
    expect(report.byStep).toEqual({ steps: { implement: 1, validate: 1 }, unknown: 0 })
    expect(report.matrix.rows.map(({ feature }) => feature)).toEqual(['first', 'last'])
  })

  it('keeps the interventions on the steps asked, none with an unknown step', () => {
    const rows = [
      featureRow('invoices', {
        interventions: [on('plan'), on('implement'), on('validate'), on(undefined)],
      }),
    ]
    const report = interventionReport(rows, { steps: ['implement', 'validate'] })
    expect(report.trend.month).toEqual([
      { period: '2026-11', feature: 'invoices', step: 'implement', interventions: 1 },
      { period: '2026-11', feature: 'invoices', step: 'validate', interventions: 1 },
    ])
    expect(report.byStep).toEqual({ steps: { implement: 1, validate: 1 }, unknown: 0 })
  })

  it('keeps the features asked, by tracker key or by name', () => {
    const rows = [
      featureRow('invoices', { trackerKey: 'DATA-14', interventions: [on('implement')] }),
      featureRow('payroll', { interventions: [on('plan')] }),
      featureRow('stock', { trackerKey: 'DATA-15', interventions: [on('validate')] }),
    ]
    const report = interventionReport(rows, { features: ['DATA-14', 'payroll'] })
    expect(report.trend.week).toEqual([
      { period: '2026-W45', feature: 'invoices', step: 'implement', interventions: 1 },
      { period: '2026-W45', feature: 'payroll', step: 'plan', interventions: 1 },
    ])
    expect(report.matrix.rows.map(({ feature }) => feature)).toEqual(['invoices', 'payroll'])
  })

  it('gives the share of delivered tickets no one stepped into, a feature-level intervention tainting none', () => {
    const rows = [
      featureRow('invoices', {
        ...delivering(T01, T02),
        interventions: [on('implement', { ticket: T01 }), on('implement', { ticket: T01 }), on('plan')],
      }),
      featureRow('payroll', {
        ...delivering(T01, T02),
        ticketsTotal: 3,
        interventions: [on('implement', { ticket: T03 })],
      }),
    ]
    expect(interventionReport(rows, {}).firstPass).toEqual({ ticketsClean: 3, ticketsDelivered: 4, rate: 0.75 })
  })

  it('counts a ticket clean when its interventions are on steps the filter leaves out', () => {
    const rows = [featureRow('invoices', { ...delivering(T01, T02), interventions: [on('plan', { ticket: T01 })] })]
    expect(interventionReport(rows, { steps: ['implement'] }).firstPass).toEqual({
      ticketsClean: 2,
      ticketsDelivered: 2,
      rate: 1,
    })
  })

  it('gives no first-pass rate when no ticket was delivered', () => {
    const rows = [featureRow('invoices', { state: 'in progress', ticketsTotal: 2, interventions: [on('implement')] })]
    expect(interventionReport(rows, {}).firstPass).toEqual({ ticketsClean: 0, ticketsDelivered: 0 })
  })

  it('gives the figures of each factory version, by its first run, the records with none under unknown', () => {
    const overlay = '0123456789abcdef0123456789abcdef01234567'
    const rows = [
      featureRow('newer', {
        startedAt: '2026-11-20T09:00:00.000Z',
        factory: { version: '0.4.0', overlay },
        ...delivering(T01, T02),
        ticketsTotal: 3,
        interventions: [on('implement', { ticket: T01 })],
      }),
      featureRow('old', { startedAt: '2026-09-01T09:00:00.000Z', interventions: [on(undefined), on('plan')] }),
      featureRow('first-new', {
        startedAt: '2026-11-10T09:00:00.000Z',
        factory: { version: '0.4.0', overlay },
        ...delivering(T01),
      }),
      featureRow('bare', {
        startedAt: '2026-10-01T09:00:00.000Z',
        factory: { version: '0.3.2' },
        ...delivering(T01),
        interventions: [on('implement', { ticket: T01 })],
      }),
    ]
    expect(interventionReport(rows, {}).byFactory).toEqual([
      {
        version: 'unknown',
        firstRun: '2026-09-01T09:00:00.000Z',
        interventions: 2,
        features: 1,
        tickets: 0,
        firstPass: { ticketsClean: 0, ticketsDelivered: 0 },
      },
      {
        version: '0.3.2',
        firstRun: '2026-10-01T09:00:00.000Z',
        interventions: 1,
        features: 1,
        tickets: 1,
        firstPass: { ticketsClean: 0, ticketsDelivered: 1, rate: 0 },
      },
      {
        version: '0.4.0 0123456',
        firstRun: '2026-11-10T09:00:00.000Z',
        interventions: 1,
        features: 2,
        tickets: 4,
        firstPass: { ticketsClean: 2, ticketsDelivered: 3, rate: 2 / 3 },
      },
    ])
  })
})
