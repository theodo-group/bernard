import type { OpenQuestionId, StepId, TicketId } from '@bernard/contracts/ids'
import type { StepContext, StepOutcome } from './step/step.ts'

/** A decision the orchestrator took instead of a human, under a `decide-and-log` policy (ADR-0007). */
export interface Decision {
  step: StepId
  ticket?: TicketId
  kind: 'open-questions' | 'auto-approval'
  detail: string
}

/** Events a human (through the CLI, a forge or a tracker adapter) sends to a waiting pipeline. */
export type HumanEvent =
  | { type: 'gate.approved' }
  | { type: 'gate.changesRequested'; feedback: string }
  | { type: 'pr.merged' }
  | { type: 'step.completed'; outcome: StepOutcome }
  | { type: 'questions.answered'; answers: ReadonlyMap<OpenQuestionId, string> }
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

export function decision(
  context: StepContext,
  { step, kind, detail }: { step: StepId; kind: Decision['kind']; detail: string },
): Decision {
  return {
    step,
    kind,
    detail,
    ...(context.ticket !== undefined && { ticket: context.ticket }),
  }
}
