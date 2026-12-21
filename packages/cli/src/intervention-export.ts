import type {
  ExportInterventions,
  FirstPass,
  InterventionReport,
  MatrixRow,
  ReadProject,
  StepCounts,
  TrendPeriod,
} from '@bernard/viewer/shared/project'

const UNKNOWN_STEP = 'unknown'
const CSV_HEADER = 'period,tracker_key,title,step,interventions'
const SUMMARY_HEADER = 'first_pass_rate,tickets_clean,tickets_delivered'

const BAR_WIDTH = 48
const BAR_GAP = 16
const CHART_HEIGHT = 160
const LABEL_SPACE = 24

const percent = (rate: number): string => `${Math.round(rate * 100)}%`

const useCasesOf = (report: InterventionReport): Map<string, MatrixRow> =>
  new Map(report.matrix.rows.map((row) => [row.feature, row]))

// Warning: a spreadsheet runs a cell that starts with =, +, - or @ as a formula, and a title comes from the tracker.
const FORMULA = /^[=+\-@\t\r]/

function csvField(value: string | number): string {
  const text = String(value)
  const safe = FORMULA.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

const csvLine = (fields: (string | number)[]): string => fields.map(csvField).join(',')

export function renderCsv(report: InterventionReport, { by }: { by: TrendPeriod }): string {
  const useCases = useCasesOf(report)
  const rows = report.trend[by].map(({ period, feature, step, interventions }) => {
    const useCase = useCases.get(feature)
    return csvLine([period, useCase?.trackerKey ?? '', useCase?.title ?? feature, step ?? UNKNOWN_STEP, interventions])
  })
  const { ticketsClean, ticketsDelivered, rate } = report.firstPass
  const summary = csvLine([rate === undefined ? '' : percent(rate), ticketsClean, ticketsDelivered])
  return [CSV_HEADER, ...rows, '', SUMMARY_HEADER, summary, ''].join('\n')
}

function escapeHtml(text: string | number): string {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function headline({ ticketsClean, ticketsDelivered, rate }: FirstPass): string {
  if (rate === undefined) {
    return '<p class="headline">No ticket delivered in this period.</p>'
  }
  return `<p class="headline"><strong>${percent(rate)}</strong> of tickets delivered with no one stepping in <span>(${ticketsClean} of ${ticketsDelivered})</span></p>`
}

const cell = (count: number): string => `<td${count === 0 ? ' class="zero"' : ''}>${count}</td>`

const cellsOf = (steps: string[], counts: StepCounts): number[] => [
  ...steps.map((step) => counts.steps[step] ?? 0),
  counts.unknown,
]

function matrixTable(report: InterventionReport): string {
  const { steps, rows } = report.matrix
  if (rows.length === 0) {
    return '<p>No use case in this period.</p>'
  }
  const head = ['Use case', ...steps, 'unknown step'].map((label) => `<th>${escapeHtml(label)}</th>`).join('')
  const body = rows.map(({ feature, trackerKey, title, cells }) => {
    const label = trackerKey === undefined ? feature : `${trackerKey} ${title ?? feature}`
    return `<tr><th>${escapeHtml(label)}</th>${cellsOf(steps, cells).map(cell).join('')}</tr>`
  })
  return `<table><thead><tr>${head}</tr></thead><tbody>${body.join('')}</tbody></table>`
}

function totalsByPeriod(report: InterventionReport, by: TrendPeriod): [string, number][] {
  const totals = new Map<string, number>()
  for (const { period, interventions } of report.trend[by]) {
    totals.set(period, (totals.get(period) ?? 0) + interventions)
  }
  return [...totals]
}

function trendChart(report: InterventionReport, by: TrendPeriod): string {
  const totals = totalsByPeriod(report, by)
  if (totals.length === 0) {
    return '<p>No intervention in this period.</p>'
  }
  const highest = Math.max(...totals.map(([, count]) => count))
  const width = totals.length * (BAR_WIDTH + BAR_GAP)
  const height = CHART_HEIGHT + 2 * LABEL_SPACE
  const bars = totals.map(([period, count], index) => {
    const barHeight = Math.round((count / highest) * CHART_HEIGHT)
    const x = index * (BAR_WIDTH + BAR_GAP)
    const top = LABEL_SPACE + CHART_HEIGHT - barHeight
    const middle = x + BAR_WIDTH / 2
    return [
      `<rect x="${x}" y="${top}" width="${BAR_WIDTH}" height="${barHeight}" rx="3"/>`,
      `<text x="${middle}" y="${top - 6}">${count}</text>`,
      `<text x="${middle}" y="${height - 6}">${escapeHtml(period)}</text>`,
    ].join('')
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Human interventions per ${by}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bars.join('')}</svg>`
}

const STYLE = `
body { font-family: system-ui, sans-serif; color: #1f2328; margin: 2rem; }
h1 { font-size: 1.5rem; margin: 0 0 1rem; }
h2 { font-size: 1.1rem; margin: 2rem 0 0.75rem; }
.headline { font-size: 1.25rem; }
.headline strong { font-size: 2.5rem; color: #1a7f37; }
.headline span { color: #656d76; }
table { border-collapse: collapse; }
th, td { border-bottom: 1px solid #d0d7de; padding: 0.4rem 0.8rem; text-align: right; }
th:first-child { text-align: left; }
td.zero { color: #afb8c1; }
svg rect { fill: #0969da; }
svg text { font-size: 12px; fill: #1f2328; text-anchor: middle; }
`

export function renderHtml(report: InterventionReport, { by }: { by: TrendPeriod }): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>Human interventions</title><style>${STYLE}</style></head>`,
    '<body>',
    '<h1>Human interventions</h1>',
    headline(report.firstPass),
    '<h2>Per use case and step</h2>',
    matrixTable(report),
    `<h2>Per ${by}</h2>`,
    trendChart(report, by),
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

export const exportInterventions =
  (readProject: ReadProject): ExportInterventions =>
  async (filters, { format, by, reading }) => {
    const { interventions } = await readProject(filters, reading)
    return format === 'csv' ? renderCsv(interventions, { by }) : renderHtml(interventions, { by })
  }
