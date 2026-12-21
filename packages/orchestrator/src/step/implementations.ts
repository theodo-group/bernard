import type { StepId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline'
import { assign, type ErrorActorEvent, fromPromise } from 'xstate'
import { decision } from '#orchestrator/answer.ts'
import { blockImplementations } from '#orchestrator/block-implementations.ts'
import { slugOf } from '#orchestrator/branch.ts'
import { messageOf } from '#orchestrator/error-message.ts'
import type { FailureRouter } from '#orchestrator/failure/routers.ts'
import { freshStartImplementations } from '#orchestrator/fresh-start-implementations.ts'
import { liveSessions } from '#orchestrator/live-sessions.ts'
import {
  type CrashListener,
  idleRunner,
  missingRunner,
  ReplayedCrash,
  type StepRecorder,
  type StepRunner,
  type TrackRecorder,
} from '#orchestrator/ports.ts'
import { withTickets } from '#orchestrator/ticket-ref.ts'
import { checkScope, runSession } from '#orchestrator/write-scope.ts'
import { type Human, type On, type SessionDone, type StepDone, type StepParams, stepGuards } from './guards.ts'
import { failuresOf, retryFailureOf, withAttempt, withCrash } from './history.ts'
import type { StepState } from './state.ts'
import { stepStateOf, withStepState } from './state.ts'
import type { ScopeVerdict, SessionOutcome, StepContext, StepRequest, StepRun } from './step.ts'

/**
 * The guards, actions and actors every pipeline machine shares. XState types an implementation
 * against one machine's context and events; the steps' bag serves two machines, so its record is typed
 * loosely and the behaviour is pinned by the tests. The lanes' and failure budget's bags share the type: tsc
 * rejects a bag typed on its slice when spread into the ticket machine's `setup()`.
 */
// biome-ignore lint/suspicious/noExplicitAny: shared across machines with different contexts
export type SharedImplementation = any

export type Exhausted = { exhausted?: true }

interface CheckInput {
  request: StepRequest
  session: NonNullable<StepState['session']>
}

export interface MachineOptions {
  runner?: StepRunner
  recorder?: StepRecorder | undefined
  onCrash?: CrashListener | undefined
  tracks?: TrackRecorder | undefined
}

export function stepImplementations(
  pipeline: Pipeline,
  { runner = missingRunner, recorder, onCrash }: MachineOptions = {},
): {
  actors: {
    runStep: ReturnType<typeof fromPromise<SessionOutcome, StepRequest>>
    takeCheckpoint: ReturnType<typeof fromPromise<string | undefined, { request: StepRequest; needed: boolean }>>
    checkScope: ReturnType<
      typeof fromPromise<ScopeVerdict, { request: StepRequest; session: NonNullable<StepState['session']> }>
    >
  }
  guards: Record<string, SharedImplementation>
  actions: Record<string, SharedImplementation>
} {
  const { workingCopy } = runner
  if (
    Object.keys(pipeline.scopes).length > 0 &&
    workingCopy === undefined &&
    runner !== missingRunner &&
    runner !== idleRunner
  ) {
    throw new Error('the pipeline declares write scopes, but the step runner cannot read and restore the working copy')
  }
  const liveRuns = new Set<string>()
  const sessions = liveSessions()
  const runKey = ({ ticket, step, attempt }: StepRequest) => `${ticket ?? ''}/${step}/${attempt}`
  return {
    actors: {
      runStep: fromPromise<SessionOutcome, StepRequest>(({ input, signal }) => {
        const options = { signal }
        const session = async (run: StepRunner['run'], rejoin: boolean): Promise<StepRun> => {
          const ran = await (workingCopy === undefined
            ? run(input, options)
            : runSession(input, { run, workingCopy, sessions, rejoin, ...options }))
          liveRuns.add(runKey(input))
          return { ...ran, outcome: withTickets(pipeline, { request: input, outcome: ran.outcome }) }
        }
        const live = () => session((request, given) => runner.run(request, given), false)
        const { rejoin } = runner
        const done =
          recorder === undefined
            ? live().then((ran) => ran.outcome)
            : recorder.run(input, {
                live,
                rejoin: rejoin === undefined ? undefined : () => session(rejoin, true),
                ...options,
              })
        // Warning: a side branch, not a `then` on the returned promise: replay is ordered by the ticks the step takes.
        done.catch((error: unknown) => {
          if (!signal.aborted && !(error instanceof ReplayedCrash)) {
            onCrash?.(input, error instanceof Error ? error : new Error(String(error)))
          }
        })
        return done
      }),
      takeCheckpoint: fromPromise<string | undefined, { request: StepRequest; needed: boolean }>(
        async ({ input: { request, needed } }) =>
          needed && workingCopy !== undefined && recorder?.replaying(request) !== true
            ? workingCopy.checkpoint(request)
            : undefined,
      ),
      checkScope: fromPromise<ScopeVerdict, CheckInput>(({ input: { request, session }, signal }) => {
        const options = { signal }
        const live = async () => {
          if (workingCopy === undefined) {
            throw new Error('the scope check needs a step runner that can read and restore the working copy')
          }
          const verifyCheckpoint = session.afterFailedCheck === true || !liveRuns.has(runKey(request))
          return checkScope(request, { workingCopy, sessions, session, verifyCheckpoint, signal })
        }
        return recorder === undefined ? live() : recorder.check(request, { live, ...options })
      }),
    },
    guards: stepGuards,
    actions: {
      enterStep: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, crashes: 0 }),
      })),
      resetCrashes: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, crashes: 0 }),
      })),
      allowPaths: assign({
        allowed: ({ context, event }: Human<'allow'>) => [...new Set([...context.allowed, ...event.paths])],
      }),
      countRerun: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, crashes: stepStateOf(context, params.step).crashes + 1 }),
      })),
      countCrash: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, crashes: stepStateOf(context, params.step).crashes + 1 }),
        history: withCrash(context, params.step),
      })),
      holdSession: assign(({ context, event }: SessionDone, params: StepParams) => {
        const { scopeCheck, ...outcome } = event.output
        return {
          steps: withStepState(context, {
            step: params.step,
            session: scopeCheck && { outcome, checkpoint: scopeCheck.checkpoint },
            sharedCheckpoint: undefined,
          }),
        }
      }),
      abandonSession: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, session: undefined, last: undefined }),
        history: withAttempt(context, { step: params.step, outcome: { result: 'blocked', openQuestions: [] } }),
      })),
      markUnverified: assign(({ context }: { context: StepContext }, params: StepParams) => {
        const { session } = stepStateOf(context, params.step)
        return {
          steps: withStepState(context, {
            step: params.step,
            session: session && { ...session, afterFailedCheck: true as const },
          }),
        }
      }),
      recordScopeError: assign(({ context, event }: On<ErrorActorEvent>, params: StepParams) => {
        const { session } = stepStateOf(context, params.step)
        return {
          steps: withStepState(context, {
            step: params.step,
            error: messageOf(event.error),
            last: undefined,
            session: session && { ...session, afterFailedCheck: true as const },
          }),
        }
      }),
      recordOutcome: assign(({ context, event }: StepDone, params: StepParams) => ({
        steps: withStepState(context, {
          step: params.step,
          session: undefined,
          last: event.output,
          error: event.output.error,
        }),
        history: withAttempt(context, { step: params.step, outcome: event.output }),
        // The first slug a passed upstream step returns names the feature's branch for good (ADR-0029).
        slug: context.slug ?? (context.ticket === undefined ? slugOf(event.output) : undefined),
      })),
      recordFailure: assign(({ context }: { context: StepContext }, params: StepParams) => ({
        steps: withStepState(context, {
          step: params.step,
          error: stepStateOf(context, params.step).error ?? 'the step reported a failure',
        }),
      })),
      recordError: assign(({ context, event }: On<ErrorActorEvent>, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, error: String(event.error), last: undefined }),
        history: withCrash(context, params.step),
      })),
      recordAnswers: assign(({ context, event }: Human<'questions.answered'>, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, answers: event.answers }),
      })),
      recordFeedback: assign(({ context, event }: Human<'gate.changesRequested'>, params: StepParams) => ({
        steps: withStepState(context, { step: params.step, feedback: event.feedback }),
      })),
      clearFeedback: assign(({ context }: { context: StepContext }) => ({
        steps: Object.fromEntries(
          Object.entries(context.steps).map(([step, state]) => [step, { ...state, feedback: undefined }]),
        ),
      })),
      ...blockImplementations.actions,
      ...freshStartImplementations.actions,
      clearHumanInput: assign(({ context, event }: StepDone, params: StepParams) =>
        event.output.result !== 'passed'
          ? {}
          : { steps: withStepState(context, { step: params.step, answers: undefined, feedback: undefined }) },
      ),
      forwardFailure: assign(
        ({ context }: { context: StepContext }, params: StepParams & Exhausted & { to?: StepId }) => ({
          failures: failuresOf(context, params),
        }),
      ),
      forwardRetryFailure: assign(
        ({ context }: { context: StepContext }, params: { step: StepId; routers: FailureRouter[] }) => ({
          failures: retryFailureOf(context, params),
        }),
      ),
      resumeAt: assign({ resume: (_: unknown, params: { step: StepId }) => params.step }),
      forgetResume: assign({ resume: undefined }),
      clearFailures: assign({ failures: undefined }),
      clearFailuresOnPass: assign(({ context, event }: StepDone) =>
        event.output.result === 'passed' ? { failures: undefined } : { failures: context.failures },
      ),
      logOpenQuestions: assign({
        decisions: ({ context, event }: StepDone, params: StepParams) => {
          const questions = event.output.openQuestions
          if (questions.length === 0) {
            return context.decisions
          }
          return [
            ...context.decisions,
            decision(context, {
              step: params.step,
              kind: 'open-questions',
              detail: questions.map((q) => q.question).join(' | '),
            }),
          ]
        },
      }),
      logAutoApproval: assign({
        decisions: ({ context }: { context: StepContext }, params: StepParams) => [
          ...context.decisions,
          decision(context, {
            step: params.step,
            kind: 'auto-approval',
            detail: 'approved without a human, per the gate policy',
          }),
        ],
      }),
    },
  }
}
