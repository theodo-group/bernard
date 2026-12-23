import type { StepId } from '@bernard/contracts/ids'
import type { FailureRouter } from '#orchestrator/failure/routers.ts'
import { stepStateOf } from './state.ts'
import type { StepAttempt, StepContext, StepOutcome } from './step.ts'

export function withAttempt(
  context: StepContext,
  { step, outcome }: { step: StepId; outcome: StepOutcome },
): StepAttempt[] {
  return [
    ...context.history,
    {
      step,
      ...(context.actorId.ticket !== undefined && { ticket: context.actorId.ticket }),
      attempt: nextAttempt(context, step),
      result: outcome.result,
      ...(outcome.failureClass !== undefined && { failureClass: outcome.failureClass }),
    },
  ]
}

export const interrupted = (context: StepContext, step: StepId) =>
  withAttempt(context, { step, outcome: { result: 'blocked', decisions: [] } })

export function withCrash(context: StepContext, step: StepId): StepAttempt[] {
  return [
    ...context.history,
    {
      step,
      ...(context.actorId.ticket !== undefined && { ticket: context.actorId.ticket }),
      attempt: nextAttempt(context, step),
      result: 'crashed',
    },
  ]
}

export function nextAttempt(context: StepContext, step: StepId): number {
  return currentAttempt(context, step) + 1
}

export function currentAttempt(context: StepContext, step: StepId): number {
  return attemptsOf(context, step).length
}

function attemptsOf(context: StepContext, step: StepId): StepAttempt[] {
  return context.history.filter((attempt) => attempt.step === step && attempt.ticket === context.actorId.ticket)
}

export function failuresOf(
  context: StepContext,
  params: { step: StepId; to?: StepId; exhausted?: true },
): StepContext['failures'] {
  const { last } = stepStateOf(context, params.step)
  const kept =
    params.to === params.step && params.exhausted !== true ? (context.failures ?? []).filter(isExhausted) : []
  return [
    ...kept,
    {
      step: {
        id: params.step,
        // The failed attempt is already in the history.
        attempt: currentAttempt(context, params.step),
      },
      ...(last?.failureClass !== undefined && { class: last.failureClass }),
      ...(last?.error !== undefined && { error: last.error }),
      ...(params.exhausted === true && { exhausted: true as const }),
    },
  ]
}

export function retryFailureOf(
  context: StepContext,
  params: { step: StepId; routers: FailureRouter[] },
): StepContext['failures'] {
  const failed = context.history.findLast(
    (attempt) =>
      attempt.ticket === context.actorId.ticket &&
      attempt.result === 'failed' &&
      params.routers.some(
        ({ steps, routes }) =>
          steps.includes(attempt.step) && (routes[attempt.failureClass ?? 'default'] ?? routes.default) === params.step,
      ),
  )
  if (failed === undefined) {
    return undefined
  }
  const { last } = stepStateOf(context, failed.step)
  const isLatest = currentAttempt(context, failed.step) === failed.attempt
  const error = isLatest && last?.result === 'failed' ? last.error : undefined
  return [
    {
      step: { id: failed.step, attempt: failed.attempt },
      ...(failed.failureClass !== undefined && { class: failed.failureClass }),
      ...(error !== undefined && { error }),
    },
  ]
}

function isExhausted(failure: { exhausted?: true }): boolean {
  return failure.exhausted === true
}
