import type { FactoryFigures, FirstPass, Intervention, InterventionRow, TrendPoint } from '#viewer/shared/project.ts'
import { NONE, utcDayOf } from './format.ts'
import type { Format } from './format-for.ts'

const LABEL: Record<Intervention, string> = {
  retry: 'retry',
  allow: 'allowance',
  block: 'block',
  'decisions.answered': 'answers',
  'questions.answered': 'answers',
  'gate.changesRequested': 'changes requested',
}

export const interventionLabel = (event: Intervention) => LABEL[event]

export const interventionOf = ({ event, ticket, at }: InterventionRow) =>
  [LABEL[event], ticket !== undefined && `on ${ticket}`, at !== undefined && utcDayOf(at)].filter(Boolean).join(' · ')

export const interventionKinds = (rows: InterventionRow[]) =>
  [...new Set(rows.map(({ event }) => LABEL[event]))].join(', ')

export const firstPassOf = ({ ticketsClean, ticketsDelivered, rate }: FirstPass, { percent }: Format) => ({
  value: rate === undefined ? NONE : percent(rate),
  detail: `${ticketsClean} of ${ticketsDelivered} tickets delivered with no one stepping in`,
})

export function trendOf(points: TrendPoint[]): { period: string; interventions: number }[] {
  const totals = new Map<string, number>()
  for (const { period, interventions } of points) {
    totals.set(period, (totals.get(period) ?? 0) + interventions)
  }
  return [...totals]
    .map(([period, interventions]) => ({ period, interventions }))
    .toSorted((a, b) => a.period.localeCompare(b.period))
}

export function comparisonOf(
  byFactory: FactoryFigures[],
  version: string,
): { before?: FactoryFigures | undefined; after: FactoryFigures } | undefined {
  const index = byFactory.findIndex((figures) => figures.version === version)
  const after = byFactory[index]
  return after === undefined ? undefined : { before: byFactory[index - 1], after }
}
