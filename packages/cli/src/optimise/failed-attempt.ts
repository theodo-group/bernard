import type { ActorRef } from '@bernard/contracts/actor-ref'
import type { settledOutcome } from '@bernard/orchestrator/record/layout'
import type { Occurrence, RecordSample } from './causes.ts'

export interface FailedAttempt {
  ref: ActorRef
  step: string
  attempt: number
  failureClass: string
  at?: string
  sample?: RecordSample
}

export function failedAttempt({
  settled,
  ref,
  at,
  sample,
}: {
  settled: NonNullable<ReturnType<typeof settledOutcome>>
  ref: ActorRef
  at?: string
  sample: (text: string, attempt?: number) => RecordSample
}): FailedAttempt | undefined {
  if (settled.outcome.result !== 'failed') {
    return undefined
  }
  return {
    ref,
    step: settled.step,
    attempt: settled.attempt,
    failureClass: settled.outcome.failureClass ?? 'unclassified',
    ...(at !== undefined && { at }),
    ...(settled.outcome.error !== undefined && { sample: sample(settled.outcome.error, settled.attempt) }),
  }
}

export function failureOccurrence({ ref, step, failureClass, at, sample }: FailedAttempt): Occurrence {
  return {
    kind: 'failure',
    step,
    failureClass,
    feature: ref.feature,
    ...(at !== undefined && { at }),
    ...(sample !== undefined && { sample }),
  }
}
