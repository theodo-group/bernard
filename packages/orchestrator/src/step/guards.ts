import type { StepId } from '@bernard/contracts/ids'
import type { DoneActorEvent } from 'xstate'
import { answersCheck, type HumanEvent } from '#orchestrator/status/answer.ts'
import { stepStateOf } from './state.ts'
import type { ScopeVerdict, SessionOutcome, StepContext, StepOutcome } from './step.ts'

/** What an implementation runs on: each one declares the event it is wired to. */
export type On<E> = { context: StepContext; event: E }
export type StepDone = On<DoneActorEvent<StepOutcome>>
export type SessionDone = On<DoneActorEvent<SessionOutcome>>
export type CheckDone = On<DoneActorEvent<ScopeVerdict>>
export type Human<T extends HumanEvent['type']> = On<Extract<HumanEvent, { type: T }>>

export type StepParams = { step: StepId }

export const stepGuards = {
  scopePending: ({ event }: SessionDone) => event.output.scopeCheck !== undefined,
  restarts: ({ event }: CheckDone) => 'restart' in event.output,
  sessionHeld: ({ context }: { context: StepContext }, params: StepParams) =>
    stepStateOf(context, params.step).session !== undefined,
  blockedOnDecisions: ({ context, event }: StepDone) =>
    event.output.decisions.length > 0 && context.pipeline.decisions === 'block',
  resultBlocked: ({ event }: StepDone) => event.output.result === 'blocked',
  stepBlocked: ({ context }: { context: StepContext }, params: StepParams) =>
    stepStateOf(context, params.step).last?.result === 'blocked',
  resultFailed: ({ event }: StepDone) => event.output.result === 'failed',
  retryHere: ({ event }: Human<'retry'>) => event.from === undefined,
  retryFrom: ({ context, event }: Human<'retry'> & { context: StepContext }, params: StepParams) => {
    // Warning: a step that holds a session whose scope check has not run, a sibling lane's included, is retried in
    // place, never from another step: the step entered would write on top of the unchecked work.
    const unchecked = Object.entries(context.steps).some(
      ([step, state]) => step !== params.step && state.session !== undefined,
    )
    return event.from === params.step && !unchecked
  },
  resumesAt: ({ context }: { context: StepContext }, params: StepParams) => context.resume === params.step,
  stepFailed: ({ context }: { context: StepContext }, params: StepParams) =>
    stepStateOf(context, params.step).last?.result === 'failed',
  failedAs: ({ context }: { context: StepContext }, params: StepParams & { failureClass: string }) =>
    stepStateOf(context, params.step).last?.failureClass === params.failureClass,
  outcomeFailedAs: ({ event }: StepDone, params: { failureClass: string }) =>
    event.output.result === 'failed' && event.output.failureClass === params.failureClass,
  crashesLeft: ({ context }: { context: StepContext }, params: StepParams) =>
    stepStateOf(context, params.step).crashes < context.pipeline.maxCrashes,
  // The answers name each decision of the last outcome, and no other.
  answersEveryDecision: ({ context, event }: Human<'decisions.answered'>, params: StepParams) => {
    const { unknown, unanswered } = answersCheck(
      (stepStateOf(context, params.step).last?.decisions ?? []).map(({ id }) => id),
      event.answers.keys(),
    )
    return unknown.length === 0 && unanswered.length === 0
  },
  keepsAllDecisions: ({ context, event }: Human<'decisions.answered'>, params: StepParams) =>
    (stepStateOf(context, params.step).last?.decisions ?? []).every(
      ({ id, choice }) => event.answers.get(id) === choice,
    ),
}
