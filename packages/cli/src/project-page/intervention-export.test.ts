import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { FeatureRow, InterventionRow, Project, ProjectFilters } from '@bernard/viewer/shared/project'
import { describe, expect, it } from 'vitest'
import { exportInterventions, renderCsv, renderHtml } from './intervention-export.ts'
import { interventionReport } from './intervention-report.ts'

const T01 = TicketId.parse('01')
const T02 = TicketId.parse('02')
const T03 = TicketId.parse('03')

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
  at: '2026-11-04T10:00:00.000Z',
  ...extra,
})

const ROWS = [
  featureRow('invoices', {
    trackerKey: 'DATA-14',
    title: 'Export the invoices',
    startedAt: '2026-10-28T09:00:00.000Z',
    delivered: [T01, T02],
    ticketsDone: 2,
    ticketsTotal: 2,
    costUsd: 12.75,
    aiCredits: 4321,
    interventions: [
      on('implement', { ticket: T01, at: '2026-10-30T10:00:00.000Z' }),
      on('implement', { ticket: T01, at: '2026-11-03T10:00:00.000Z' }),
      on('review', { event: 'gate.changesRequested', ticket: T01, at: '2026-11-04T10:00:00.000Z' }),
    ],
  }),
  featureRow('payroll', {
    startedAt: '2026-11-05T09:00:00.000Z',
    delivered: [T03],
    ticketsDone: 1,
    ticketsTotal: 1,
    interventions: [on(undefined, { event: 'block', at: '2026-11-06T10:00:00.000Z' })],
  }),
]

const report = (filter: ProjectFilters = {}) => interventionReport(ROWS, filter)

describe('the CSV export of the interventions', () => {
  it('holds one row per month, use case and step, then the first-pass rate in a summary section', () => {
    expect(renderCsv(report(), { by: 'month' })).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-10,DATA-14,Export the invoices,implement,1',
        '2026-11,DATA-14,Export the invoices,implement,1',
        '2026-11,DATA-14,Export the invoices,review,1',
        '2026-11,,payroll,unknown,1',
        '',
        'first_pass_rate,tickets_clean,tickets_delivered',
        '67%,2,3',
        '',
      ].join('\n'),
    )
  })

  it('holds one row per ISO week with --by week', () => {
    expect(renderCsv(report(), { by: 'week' }).split('\n').slice(1, 4)).toEqual([
      '2026-W44,DATA-14,Export the invoices,implement,1',
      '2026-W45,DATA-14,Export the invoices,implement,1',
      '2026-W45,DATA-14,Export the invoices,review,1',
    ])
  })

  it('keeps only the features started within the period', () => {
    expect(renderCsv(report({ from: '2026-11-01' }), { by: 'month' })).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-11,,payroll,unknown,1',
        '',
        'first_pass_rate,tickets_clean,tickets_delivered',
        '100%,1,1',
        '',
      ].join('\n'),
    )
  })

  it('keeps only the features named, by tracker key or name', () => {
    expect(renderCsv(report({ features: ['DATA-14'] }), { by: 'month' })).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '2026-10,DATA-14,Export the invoices,implement,1',
        '2026-11,DATA-14,Export the invoices,implement,1',
        '2026-11,DATA-14,Export the invoices,review,1',
        '',
        'first_pass_rate,tickets_clean,tickets_delivered',
        '50%,1,2',
        '',
      ].join('\n'),
    )
  })

  it('leaves the first-pass rate blank when no ticket was delivered', () => {
    expect(renderCsv(report({ from: '2027-01-01' }), { by: 'month' })).toBe(
      [
        'period,tracker_key,title,step,interventions',
        '',
        'first_pass_rate,tickets_clean,tickets_delivered',
        ',0,0',
        '',
      ].join('\n'),
    )
  })

  it('quotes a title holding a comma or a quote, and defuses one a spreadsheet would run as a formula', () => {
    const rows = [
      featureRow('quoted', { trackerKey: 'DATA-1', title: 'Pay, then "bill"', interventions: [on('plan')] }),
      featureRow('formula', { trackerKey: 'DATA-2', title: '=HYPERLINK("x")', interventions: [on('plan')] }),
    ]
    expect(renderCsv(interventionReport(rows, {}), { by: 'month' }).split('\n').slice(1, 3)).toEqual([
      `2026-11,DATA-2,"'=HYPERLINK(""x"")",plan,1`,
      '2026-11,DATA-1,"Pay, then ""bill""",plan,1',
    ])
  })
})

describe('the HTML export of the interventions', () => {
  it('heads the page with the first-pass rate and its counts', () => {
    expect(renderHtml(report(), { by: 'month' })).toContain(
      '<p class="headline"><strong>67%</strong> of tickets delivered with no one stepping in <span>(2 of 3)</span></p>',
    )
  })

  it('says no ticket was delivered instead of a rate when none was', () => {
    const page = renderHtml(report({ from: '2027-01-01' }), { by: 'month' })
    expect(page).toContain('<p class="headline">No ticket delivered in this period.</p>')
    expect(page).toContain('<p>No use case in this period.</p>')
    expect(page).toContain('<p>No intervention in this period.</p>')
    expect(page).not.toContain('<table>')
    expect(page).not.toContain('<svg')
  })

  it('tables the use cases by tracker key and title, or by name, against the steps and the unknown step', () => {
    expect(renderHtml(report(), { by: 'month' })).toContain(
      [
        '<table><thead><tr><th>Use case</th><th>implement</th><th>review</th><th>unknown step</th></tr></thead><tbody>',
        '<tr><th>DATA-14 Export the invoices</th><td>2</td><td>1</td><td class="zero">0</td></tr>',
        '<tr><th>payroll</th><td class="zero">0</td><td class="zero">0</td><td>1</td></tr>',
        '</tbody></table>',
      ].join(''),
    )
  })

  it('draws the trend as one inline SVG bar per period, the highest at full height', () => {
    const page = renderHtml(report(), { by: 'month' })
    expect(page).toContain('<h2>Per month</h2>')
    expect(page).toContain(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Human interventions per month" width="128" height="208" viewBox="0 0 128 208">',
        '<rect x="0" y="131" width="48" height="53" rx="3"/><text x="24" y="125">1</text><text x="24" y="202">2026-10</text>',
        '<rect x="64" y="24" width="48" height="160" rx="3"/><text x="88" y="18">3</text><text x="88" y="202">2026-11</text>',
        '</svg>',
      ].join(''),
    )
  })

  it('draws the trend per ISO week with --by week', () => {
    const page = renderHtml(report(), { by: 'week' })
    expect(page).toContain('<h2>Per week</h2>')
    expect(page).toContain('<text x="24" y="202">2026-W44</text>')
    expect(page).toContain('<text x="88" y="202">2026-W45</text>')
  })

  it('is one static page: its style inline, with no script, link, image or remote asset', () => {
    const page = renderHtml(report(), { by: 'month' })
    expect(page.startsWith('<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8">')).toBe(true)
    expect(page).toContain('<style>')
    for (const remote of ['<script', '<link', '<img', 'src=', 'href=', 'url(', '@import', 'https://']) {
      expect(page).not.toContain(remote)
    }
  })

  it('escapes a title that holds markup', () => {
    const rows = [
      featureRow('tricky', {
        trackerKey: 'DATA-3',
        title: '<script>alert("x")</script> & co',
        interventions: [on('plan')],
      }),
    ]
    expect(renderHtml(interventionReport(rows, {}), { by: 'month' })).toContain(
      '<th>DATA-3 &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co</th>',
    )
  })
})

describe('the export of the interventions', () => {
  const project = (interventions: Project['interventions']): Project => ({
    config: {
      pipelines: [],
      steps: [],
      adapters: { forge: { type: 'github' }, records: { type: 'branch' }, telemetry: { type: 'jsonl' } },
    },
    features: ROWS,
    totals: {
      features: 2,
      ticketsDone: 3,
      ticketsTotal: 3,
      attempts: 6,
      timedAttempts: 0,
      durationMs: 0,
      costUsd: 12.75,
    },
    steps: [],
    interventions,
    skipped: [],
  })

  it('renders the figures the project page reads, with its filters and reading, in the format asked', async () => {
    const asked: [ProjectFilters, string][] = []
    const exported = exportInterventions(async (filters, reading) => {
      asked.push([filters, reading])
      return project(report(filters))
    })

    expect(await exported({ from: '2026-11-01' }, { format: 'csv', by: 'month', reading: 'one' })).toBe(
      renderCsv(report({ from: '2026-11-01' }), { by: 'month' }),
    )
    expect(await exported({ features: ['DATA-14'] }, { format: 'html', by: 'week', reading: 'two' })).toBe(
      renderHtml(report({ features: ['DATA-14'] }), { by: 'week' }),
    )
    expect(asked).toEqual([
      [{ from: '2026-11-01' }, 'one'],
      [{ features: ['DATA-14'] }, 'two'],
    ])
  })

  it('holds counts only: none of the cost, credits, usage, feedback, answers or reason of the records', async () => {
    const exported = exportInterventions(async () => project(report()))
    for (const format of ['csv', 'html'] as const) {
      const text = await exported({}, { format, by: 'month', reading: 'one' })
      for (const content of ['12.75', '4321', 'usage', 'feedback', 'answers', 'reason', 'cost', 'token', 'prompt']) {
        expect(text).not.toContain(content)
      }
    }
  })
})
