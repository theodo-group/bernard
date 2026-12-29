import { answerOf, type DecisionStatus, type PlacedDecision, questionOf, statusOf, whyOf } from './decisions.ts'

export interface DecisionFilter {
  query: string
  /** The statuses shown. None shows every decision. */
  kinds: string[]
}

export const NO_DECISION_FILTER: DecisionFilter = { query: '', kinds: [] }

/** A step of the feature or of a ticket, as the page's address names it: `feature/plan`, `ticket-01/implement`. */
export const scopeOf = ({ ticket, step }: { ticket?: string | undefined; step: string }) =>
  `${ticket === undefined ? 'feature' : `ticket-${ticket}`}/${step}`

export const scopeLabel = (scope: string) => scope.replace(/^ticket-/, '').replace('/', ' · ')

export const inScope = (decisions: PlacedDecision[], scope: string | undefined) =>
  scope === undefined ? decisions : decisions.filter((placed) => scopeOf(placed) === scope)

function countsOf<Key extends string>(keys: Key[]): { key: Key; count: number }[] {
  const counts = new Map<Key, number>()
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].map(([key, count]) => ({ key, count }))
}

/** The steps that took decisions with how many, in the order the run took them. */
export const decisionScopes = (decisions: PlacedDecision[]) => countsOf(decisions.map(scopeOf))

/** The decisions by the attempt, or the gate, that took them. */
export function decisionSections(
  decisions: PlacedDecision[],
): { key: string; first: PlacedDecision; decisions: PlacedDecision[] }[] {
  const sections = new Map<string, { key: string; first: PlacedDecision; decisions: PlacedDecision[] }>()
  for (const placed of decisions) {
    const key = `${scopeOf(placed)}#${placed.attempt ?? ''}`
    const section = sections.get(key) ?? { key, first: placed, decisions: [] }
    section.decisions.push(placed)
    sections.set(key, section)
  }
  return [...sections.values()]
}

const STATUSES: DecisionStatus[] = ['awaiting', 'changed', 'confirmed', 'taken-alone', 'auto-approval', 'open-question']

/** The statuses the decisions hold with how many, what waits on a human first. */
export const decisionStatuses = (decisions: PlacedDecision[]) =>
  countsOf(decisions.map(statusOf)).toSorted((a, b) => STATUSES.indexOf(a.key) - STATUSES.indexOf(b.key))

function textsOf(placed: PlacedDecision): string[] {
  const { decision, ticket, step } = placed
  const agent = decision.kind === 'agent' ? [decision.choice, ...(decision.options ?? [])] : []
  return [questionOf(placed), answerOf(placed), whyOf(placed), ticket, step, ...agent].filter(
    (text) => text !== undefined,
  )
}

export function keptDecisions(decisions: PlacedDecision[], { query, kinds }: DecisionFilter): PlacedDecision[] {
  const sought = query.trim().toLowerCase()
  return decisions.filter(
    (placed) =>
      (kinds.length === 0 || kinds.includes(statusOf(placed))) &&
      textsOf(placed).some((text) => text.toLowerCase().includes(sought)),
  )
}
