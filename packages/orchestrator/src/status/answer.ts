import type { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import type { RecordedDecision } from '@bernard/contracts/record/record'
import type { StepContext, StepOutcome } from '#orchestrator/step/step.ts'

/**
 * A decision on record (ADR-0007, ADR-0081): one an agent step logged, with its status and a human's answer, or a gate
 * the orchestrator approved instead of a human under a `decide-and-log` policy.
 */
export type Decision = RecordedDecision

/** Events a human (through the CLI, a forge or a tracker adapter) sends to a waiting pipeline. */
export type HumanEvent =
  | { type: 'gate.approved' }
  | { type: 'gate.changesRequested'; feedback: string }
  | { type: 'pr.merged' }
  | { type: 'step.completed'; outcome: StepOutcome }
  | { type: 'decisions.answered'; answers: ReadonlyMap<DecisionId, string> }
  | { type: 'decisions.confirmed' }
  | { type: 'retry'; from?: StepId | undefined }
  | { type: 'fresh' }
  | { type: 'allow'; paths: string[]; by: string }
  | { type: 'block'; reason: string; byFeature?: true | undefined; parked?: TicketId[] | undefined }

export function answersCheck(open: string[], given: Iterable<string>): { unknown: string[]; unanswered: string[] } {
  const answered = new Set(given)
  return {
    unknown: [...answered].filter((id) => !open.includes(id)),
    unanswered: open.filter((id) => !answered.has(id)),
  }
}

type Placed<D> = D extends D ? Omit<D, 'ticket'> : never

export function decision(context: StepContext, taken: Placed<Decision>): Decision {
  return { ...taken, ...(context.actorId.ticket !== undefined && { ticket: context.actorId.ticket }) }
}
