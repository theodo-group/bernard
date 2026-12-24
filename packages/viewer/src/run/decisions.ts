import type { RecordedDecision } from '@bernard/contracts/record/record'
import type { Attempt, RunView } from './derive.ts'
import type { DecisionEvent } from './trace.ts'

type AgentStatus = Extract<RecordedDecision, { kind: 'agent' }>['status'] | 'awaiting'

export type RunDecision =
  | { kind: 'agent'; id: string; question: string; choice: string; why: string; answer?: string; status: AgentStatus }
  | { kind: 'open-question'; id: string; question: string }
  | { kind: 'auto-approval'; detail: string }

interface Place {
  ticket?: string | undefined
  step: string
  attempt?: number | undefined
}

export type PlacedDecision = Place & { decision: RunDecision }

type DecisionGroup = Place & { decisions: RunDecision[] }

export const questionOf = ({ step, decision }: PlacedDecision) =>
  decision.kind === 'auto-approval' ? `Gate ${step}` : decision.question

export function answerOf({ decision }: PlacedDecision) {
  if (decision.kind === 'auto-approval') {
    return 'Approuvée'
  }
  return decision.kind === 'agent' ? (decision.answer ?? decision.choice) : undefined
}

export function whyOf({ decision }: PlacedDecision) {
  if (decision.kind === 'auto-approval') {
    return decision.detail
  }
  return decision.kind === 'agent' ? decision.why : undefined
}

const keyOf = ({ ticket, step, attempt }: Place) => JSON.stringify([ticket ?? null, step, attempt ?? null])

function groupOf(groups: Map<string, DecisionGroup>, place: Place): DecisionGroup {
  const key = keyOf(place)
  const group = groups.get(key) ?? { ...place, decisions: [] }
  groups.set(key, group)
  return group
}

function fromAttempt(attempt: Attempt): RunDecision[] {
  const questions = (attempt.outcome?.openQuestions ?? []).map(
    ({ id, question }): RunDecision => ({ kind: 'open-question', id, question }),
  )
  const agents = (attempt.outcome?.decisions ?? []).map(
    ({ id, question, choice, why }): RunDecision => ({ kind: 'agent', id, question, choice, why, status: 'awaiting' }),
  )
  return [...questions, ...agents]
}

type TimelineEntry = { at: string; attempt: Attempt } | { at: string; event: DecisionEvent }

function applyDecisionEvent(groups: Map<string, DecisionGroup>, { decision }: DecisionEvent) {
  if (decision.kind === 'auto-approval') {
    groupOf(groups, { ticket: decision.ticket, step: decision.step }).decisions.push({
      kind: 'auto-approval',
      detail: decision.detail,
    })
  }
  if (decision.kind === 'agent') {
    const { ticket, step, attempt, id, question, choice, why, answer, status } = decision
    const recorded: RunDecision = {
      kind: 'agent',
      id,
      question,
      choice,
      why,
      status,
      ...(answer !== undefined && { answer }),
    }
    const { decisions } = groupOf(groups, { ticket, step, attempt })
    const index = decisions.findIndex((each) => each.kind === 'agent' && each.id === id)
    decisions.splice(index === -1 ? decisions.length : index, index === -1 ? 0 : 1, recorded)
  }
}

export function runDecisions(view: Pick<RunView, 'attempts' | 'decisions'>): PlacedDecision[] {
  const groups = new Map<string, DecisionGroup>()
  const timeline: TimelineEntry[] = [
    ...view.attempts.map((attempt) => ({ at: attempt.endedAt ?? attempt.startedAt, attempt })),
    ...view.decisions.map((event) => ({ at: event.at, event })),
  ].toSorted((a, b) => a.at.localeCompare(b.at))
  for (const next of timeline) {
    if ('event' in next) {
      applyDecisionEvent(groups, next.event)
      continue
    }
    const { ticket, step, attempt } = next.attempt
    const decisions = fromAttempt(next.attempt)
    if (decisions.length > 0) {
      const group = groupOf(groups, { ticket, step, attempt })
      const recorded = new Set(group.decisions.map((each) => 'id' in each && each.id))
      group.decisions.push(...decisions.filter((each) => !('id' in each && recorded.has(each.id))))
    }
  }
  return [...groups.values()].flatMap(({ decisions, ...place }) =>
    decisions.map((decision) => ({ ...place, decision })),
  )
}
