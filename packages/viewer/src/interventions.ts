import type { TFunction } from 'i18next'
import type { FactoryFigures, FirstPass, Intervention, InterventionRow, TrendPoint } from '#viewer/shared/project.ts'
import { NONE, utcDayOf } from './format.ts'
import { formatFor } from './format-for.ts'
import { i18n } from './i18n/i18n.ts'
import type { Language } from './i18n/languages.ts'

const LABEL = {
  retry: 'project.interventions.kinds.retry',
  allow: 'project.interventions.kinds.allowance',
  block: 'project.interventions.kinds.block',
  'decisions.answered': 'project.interventions.kinds.answers',
  'questions.answered': 'project.interventions.kinds.answers',
  'gate.changesRequested': 'project.interventions.kinds.changesRequested',
} as const satisfies Record<Intervention, string>

export const interventionLabel = (event: Intervention, t: TFunction) => t(LABEL[event])

export const interventionOf = ({ event, ticket, at }: InterventionRow, t: TFunction) =>
  [
    t(LABEL[event]),
    ticket !== undefined && t('project.interventions.onTicket', { ticket }),
    at !== undefined && utcDayOf(at),
  ]
    .filter(Boolean)
    .join(' · ')

export const interventionKinds = (rows: InterventionRow[], t: TFunction) =>
  [...new Set(rows.map(({ event }) => t(LABEL[event])))].join(', ')

export const firstPassOf = ({ ticketsClean, ticketsDelivered, rate }: FirstPass, language: Language) => ({
  value: rate === undefined ? NONE : formatFor(language).percent(rate),
  detail: i18n.getFixedT(language)('project.firstPass.detail', { clean: ticketsClean, count: ticketsDelivered }),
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
