import {
  type FactoryFigures,
  type FeatureRow,
  type FirstPass,
  factoryVersionOf,
  type InterventionReport,
  type InterventionRow,
  keptBy,
  listedInterventions,
  type ProjectFilters,
  type StepCounts,
  type TrendPoint,
} from '@bernard/viewer/shared/project'
import { sum } from '#cli/amounts.ts'

export type ReportFilter = Pick<ProjectFilters, 'from' | 'to' | 'steps' | 'features'>

const DAY_LENGTH = 'YYYY-MM-DD'.length
const DAY_MS = 86_400_000
const THURSDAY = 4

interface KeptRow {
  row: FeatureRow
  interventions: InterventionRow[]
}

function countByStep(interventions: InterventionRow[], columns: string[] = []): StepCounts {
  const steps = new Map<string, number>(columns.map((step) => [step, 0]))
  let unknown = 0
  for (const { step } of interventions) {
    if (step === undefined) {
      unknown += 1
    } else {
      steps.set(step, (steps.get(step) ?? 0) + 1)
    }
  }
  return { steps: Object.fromEntries(steps), unknown }
}

function isoWeekOf(at: string): string {
  const date = new Date(`${at.slice(0, DAY_LENGTH)}T00:00:00.000Z`)
  const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay()
  date.setUTCDate(date.getUTCDate() + THURSDAY - weekday)
  const year = date.getUTCFullYear()
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

const monthOf = (at: string): string => at.slice(0, 'YYYY-MM'.length)

function trendBy(kept: KeptRow[], periodOf: (at: string) => string): TrendPoint[] {
  const points = new Map<string, TrendPoint>()
  for (const { row, interventions } of kept) {
    for (const { step, at } of interventions) {
      const period = periodOf(at)
      const key = [period, row.feature, step ?? ''].join('\0')
      const point = points.get(key) ?? {
        period,
        feature: row.feature,
        ...(step !== undefined && { step }),
        interventions: 0,
      }
      point.interventions += 1
      points.set(key, point)
    }
  }
  return [...points.values()].toSorted(
    (a, b) =>
      a.period.localeCompare(b.period) ||
      a.feature.localeCompare(b.feature, 'en', { numeric: true }) ||
      (a.step ?? '').localeCompare(b.step ?? ''),
  )
}

function firstPassOf(kept: KeptRow[]): FirstPass {
  const ticketsDelivered = sum(kept.map(({ row }) => row.delivered.length))
  const tainted = sum(
    kept.map(({ row, interventions }) => {
      const touched = new Set(interventions.flatMap(({ ticket }) => (ticket === undefined ? [] : [ticket])))
      return row.delivered.filter((ticket) => touched.has(ticket)).length
    }),
  )
  const ticketsClean = ticketsDelivered - tainted
  return {
    ticketsClean,
    ticketsDelivered,
    ...(ticketsDelivered > 0 && { rate: ticketsClean / ticketsDelivered }),
  }
}

function byFactoryOf(kept: KeptRow[]): FactoryFigures[] {
  const groups = Map.groupBy(kept, ({ row }) => factoryVersionOf(row.factory))
  return [...groups]
    .map(
      ([version, group]): FactoryFigures => ({
        version,
        firstRun: group.map(({ row }) => row.startedAt).toSorted()[0] ?? '',
        interventions: sum(group.map(({ interventions }) => interventions.length)),
        features: group.length,
        tickets: sum(group.map(({ row }) => row.ticketsTotal)),
        firstPass: firstPassOf(group),
      }),
    )
    .toSorted((a, b) => a.firstRun.localeCompare(b.firstRun))
}

export function interventionReport(rows: FeatureRow[], filter: ReportFilter): InterventionReport {
  const { steps } = filter
  const kept = rows.filter(keptBy(filter)).map(
    (row): KeptRow => ({
      row,
      interventions: row.interventions.filter(
        ({ step }) => steps === undefined || (step !== undefined && steps.includes(step)),
      ),
    }),
  )
  const byStep = countByStep(kept.flatMap(({ interventions }) => interventions))
  const columns = Object.keys(byStep.steps)
  return {
    list: listedInterventions(kept.map(({ row, interventions }) => ({ ...row, interventions }))),
    byStep,
    matrix: {
      steps: columns,
      rows: kept.map(({ row, interventions }) => ({
        feature: row.feature,
        ...(row.trackerKey !== undefined && { trackerKey: row.trackerKey }),
        ...(row.title !== undefined && { title: row.title }),
        cells: countByStep(interventions, columns),
      })),
    },
    trend: { week: trendBy(kept, isoWeekOf), month: trendBy(kept, monthOf) },
    firstPass: firstPassOf(kept),
    byFactory: byFactoryOf(kept),
  }
}
