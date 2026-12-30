import type { TFunction } from 'i18next'
import {
  answerOf,
  type DecisionStatus,
  type PlacedDecision,
  questionOf,
  STATUS_KEY,
  statusOf,
  whyOf,
} from './decisions.ts'
import { placeLabel, scopeLabel, scopeOf } from './scope.ts'

export interface DecisionFilter {
  query: string
  statuses: DecisionStatus[]
}

export const NO_DECISION_FILTER: DecisionFilter = { query: '', statuses: [] }

const STATUSES = [
  'awaiting',
  'changed',
  'confirmed',
  'taken-alone',
  'auto-approval',
  'open-question',
] as const satisfies DecisionStatus[]

export function decisionStatuses(
  decisions: PlacedDecision[],
  picked: DecisionStatus[] = [],
): { status: DecisionStatus; count: number }[] {
  return STATUSES.map((status) => ({
    status,
    count: decisions.filter((placed) => statusOf(placed) === status).length,
  })).filter(({ status, count }) => count > 0 || picked.includes(status))
}

export const isDecisionStatus = (value: string): value is DecisionStatus => STATUSES.some((status) => status === value)

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function shownText(placed: PlacedDecision, t: TFunction): string {
  const { decision } = placed
  const agent = decision.kind === 'agent' ? [decision.choice, ...(decision.options ?? [])] : []
  const texts = [questionOf(placed, t), answerOf(placed, t), whyOf(placed), ...agent]
  return folded(
    [...texts, scopeOf(placed), scopeLabel(scopeOf(placed)), placeLabel(placed), t(STATUS_KEY[statusOf(placed)])].join(
      '\n',
    ),
  )
}

export function keptDecisions(
  decisions: PlacedDecision[],
  { filter: { query, statuses }, t }: { filter: DecisionFilter; t: TFunction },
): PlacedDecision[] {
  const words = folded(query).split(/\s+/).filter(Boolean)
  return decisions.filter((placed) => {
    const text = shownText(placed, t)
    return (statuses.length === 0 || statuses.includes(statusOf(placed))) && words.every((word) => text.includes(word))
  })
}
