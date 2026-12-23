import type { ActorId } from '@bernard/contracts/actor-id'
import type { settledOutcome } from '@bernard/orchestrator/record/layout'
import type { Occurrence, RecordSample } from './causes.ts'

export interface FailedAttempt {
  actorId: ActorId
  step: string
  attempt: number
  failureClass: string
  at?: string
  sample?: RecordSample
}

export function failedAttempt({
  settled,
  actorId,
  at,
  sample,
}: {
  settled: NonNullable<ReturnType<typeof settledOutcome>>
  actorId: ActorId
  at?: string
  sample: (text: string, attempt?: number) => RecordSample
}): FailedAttempt | undefined {
  if (settled.outcome.result !== 'failed') {
    return undefined
  }
  return {
    actorId,
    step: settled.step,
    attempt: settled.attempt,
    failureClass: settled.outcome.failureClass ?? 'unclassified',
    ...(at !== undefined && { at }),
    ...(settled.outcome.error !== undefined && { sample: sample(settled.outcome.error, settled.attempt) }),
  }
}

export function failureOccurrence({ actorId, step, failureClass, at, sample }: FailedAttempt): Occurrence {
  return {
    kind: 'failure',
    step,
    failureClass,
    feature: actorId.feature,
    ...(at !== undefined && { at }),
    ...(sample !== undefined && { sample }),
  }
}
