import type { RecordedDecision } from '@bernard/contracts/record/record'
import type { TFunction } from 'i18next'
import { type Attempt, attemptKey, type RunView } from '#viewer/src/run/derive.ts'
import type { DecisionEvent } from '#viewer/src/run/trace.ts'

type AgentStatus = Extract<RecordedDecision, { kind: 'agent' }>['status'] | 'awaiting'

type RunDecision =
  | {
      kind: 'agent'
      id: string
      question: string
      choice: string
      why: string
      options?: string[]
      answer?: string
      status: AgentStatus
    }
  | { kind: 'open-question'; id: string; question: string }
  | { kind: 'auto-approval'; detail: string }

interface Place {
  ticket?: string | undefined
  step: string
  attempt?: number | undefined
}

export type PlacedDecision = Place & { from?: string | undefined; decision: RunDecision }

export type DecisionStatus = AgentStatus | Exclude<RunDecision['kind'], 'agent'>

type DecisionGroup = Place & { decisions: RunDecision[] }

export const questionOf = ({ step, decision }: PlacedDecision, t: TFunction) =>
  decision.kind === 'auto-approval' ? t('decisions.gate', { step }) : decision.question

export function answerOf({ decision }: PlacedDecision, t: TFunction) {
  if (decision.kind === 'auto-approval') {
    return t('decisions.approved')
  }
  return decision.kind === 'agent' ? (decision.answer ?? decision.choice) : undefined
}

export function whyOf({ decision }: PlacedDecision) {
  if (decision.kind === 'auto-approval') {
    return decision.detail
  }
  return decision.kind === 'agent' ? decision.why : undefined
}

export const STATUS_KEY = {
  awaiting: 'decisions.status.awaiting',
  changed: 'decisions.status.changed',
  confirmed: 'decisions.status.confirmed',
  'taken-alone': 'decisions.status.takenAlone',
  'auto-approval': 'decisions.status.autoApproval',
  'open-question': 'decisions.status.openQuestion',
} as const satisfies Record<DecisionStatus, string>

export const statusOf = ({ decision }: PlacedDecision): DecisionStatus =>
  decision.kind === 'agent' ? decision.status : decision.kind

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
    ({ id, question, choice, why, options }): RunDecision => ({
      kind: 'agent',
      id,
      question,
      choice,
      why,
      ...(options && { options }),
      status: 'awaiting',
    }),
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
    const { ticket, step, attempt, id, question, choice, why, options, answer, status } = decision
    const recorded: RunDecision = {
      kind: 'agent',
      id,
      question,
      choice,
      why,
      status,
      ...(options && { options }),
      ...(answer !== undefined && { answer }),
    }
    const { decisions } = groupOf(groups, { ticket, step, attempt })
    const index = decisions.findIndex((each) => each.kind === 'agent' && each.id === id)
    decisions.splice(index === -1 ? decisions.length : index, index === -1 ? 0 : 1, recorded)
  }
}

// Warning: a resumed run can run again, or rejoin, an attempt the run before it left under the same number: the one that ended took the decisions.
function attemptAt(attempts: Attempt[], { ticket, step, attempt }: Place): Attempt | undefined {
  const same = attempts.filter((a) => a.ticket === ticket && a.step === step && a.attempt === attempt)
  return same.findLast((a) => a.outcome !== undefined) ?? same.at(-1)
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
  return [...groups.values()].flatMap(({ decisions, ...place }) => {
    const attempt = attemptAt(view.attempts, place)
    return decisions.map((decision) => ({ ...place, ...(attempt && { from: attemptKey(attempt) }), decision }))
  })
}
