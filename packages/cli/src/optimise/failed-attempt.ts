import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { settledOutcome } from '@bernard/orchestrator/record/layout'
import type { Occurrence, RecordSample } from './causes.ts'

export interface FailedAttempt {
  ref: AttemptRef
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
    ref: new AttemptRef(actorId, settled),
    failureClass: settled.outcome.failureClass ?? 'unclassified',
    ...(at !== undefined && { at }),
    ...(settled.outcome.error !== undefined && { sample: sample(settled.outcome.error, settled.attempt) }),
  }
}

export function failureOccurrence({ ref, failureClass, at, sample }: FailedAttempt): Occurrence {
  return {
    kind: 'failure',
    step: ref.step,
    failureClass,
    feature: ref.actorId.feature,
    ...(at !== undefined && { at }),
    ...(sample !== undefined && { sample }),
  }
}
