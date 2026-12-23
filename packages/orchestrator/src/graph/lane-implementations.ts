import type { StepId } from '@bernard/contracts/ids'
import { assign, type DoneActorEvent, type ErrorActorEvent } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { currentAttempt, nextAttempt, withAttempt, withCrash } from '#orchestrator/step/history.ts'
import type { Exhausted, SharedImplementation } from '#orchestrator/step/implementations.ts'
import { stepStateOf, withStepState } from '#orchestrator/step/state.ts'
import type { StepContext } from '#orchestrator/step/step.ts'

export type LanesContext = StepContext & {
  /** Set while a retry re-enters a parallel step a human block parked: its lanes that ended keep their results. */
  resuming?: true | undefined
}

type LaneArgs = { context: LanesContext }
type Lanes = { lanes: StepId[] }
type LaneParams = { step: StepId }
type Leaving = { event: { type: string } }

const endedBy = (event: { type: string }, invoked: string) =>
  event.type === `xstate.done.actor.${invoked}` || event.type === `xstate.error.actor.${invoked}`

const failedLaneOf = (context: StepContext, lanes: StepId[]) =>
  lanes.find((lane) => stepStateOf(context, lane).laneEnd === 'failed')

export const laneImplementations: {
  guards: Record<string, SharedImplementation>
  actions: Record<string, SharedImplementation>
} = {
  guards: {
    checkpointTaken: ({ context }: LaneArgs, params: LaneParams) =>
      stepStateOf(context, params.step).checkpointTaken === true,
    laneEnded: ({ context }: LaneArgs, params: LaneParams & { result: 'passed' | 'failed' }) =>
      stepStateOf(context, params.step).laneEnd === params.result,
    lanesPassed: ({ context }: LaneArgs, params: Lanes) =>
      params.lanes.every((lane) => stepStateOf(context, lane).laneEnd === 'passed'),
    firstFailedLane: ({ context }: LaneArgs, params: Lanes & { lane: StepId }) =>
      failedLaneOf(context, params.lanes) === params.lane,
  },
  actions: {
    forgetCheckpoint: assign(({ context }: LaneArgs, params: LaneParams) => ({
      steps: withStepState(context, { step: params.step, checkpointTaken: undefined }),
    })),
    holdCheckpoint: assign(
      ({ context, event }: LaneArgs & { event: DoneActorEvent<string | undefined> }, params: Lanes & LaneParams) => ({
        steps: params.lanes.reduce(
          (steps, lane) => withStepState({ steps }, { step: lane, sharedCheckpoint: event.output }),
          withStepState(context, { step: params.step, checkpointTaken: true as const }),
        ),
      }),
    ),
    endLane: assign(({ context }: LaneArgs, params: LaneParams & { result: 'passed' | 'failed' }) => ({
      steps: withStepState(context, { step: params.step, laneEnd: params.result }),
    })),
    // A new entry into the parallel step runs every lane again, a retry only the lanes that did not end. A session
    // whose scope check was cut short is kept either way: its writes are checked before its lane runs again.
    enterLanes: assign(({ context }: LaneArgs, params: { steps: StepId[] }) =>
      context.resuming === true
        ? { resuming: undefined }
        : {
            steps: Object.fromEntries(
              Object.entries(context.steps).flatMap(([step, state]) => {
                if (!params.steps.some((s) => s === step)) {
                  return [[step, state]]
                }
                return state.session === undefined ? [] : [[step, { crashes: 0, session: state.session }]]
              }),
            ),
          },
    ),
    keepLanes: assign(({ context }: LaneArgs) => ({
      resuming: context.blocked === undefined ? undefined : (true as const),
    })),
    recordLaneCrash: assign(({ context, event }: LaneArgs & { event: ErrorActorEvent }, params: LaneParams) => {
      const error = messageOf(event.error)
      return {
        steps: withStepState(context, {
          step: params.step,
          error,
          last: { result: 'failed' as const, error, decisions: [] },
        }),
        history: withCrash(context, params.step),
      }
    }),
    // The session is aborted when its lane is left before it ended, by a block or by a sibling lane: the attempt counts, so that the next run is `#n+1`.
    abortOnBlock: assign(({ context, event }: LaneArgs & Leaving, params: LaneParams) =>
      endedBy(event, `run-${params.step}`)
        ? {}
        : {
            steps: withStepState(context, { step: params.step, last: undefined, session: undefined }),
            history: withAttempt(context, { step: params.step, outcome: { result: 'blocked', decisions: [] } }),
          },
    ),
    markUnverifiedOnBlock: assign(({ context, event }: LaneArgs & Leaving, params: LaneParams) => {
      const { session } = stepStateOf(context, params.step)
      return endedBy(event, `check-${params.step}`) || session === undefined
        ? {}
        : {
            steps: withStepState(context, {
              step: params.step,
              session: { ...session, afterFailedCheck: true as const },
            }),
          }
    }),
    parkLanes: assign(
      ({ context, event }: LaneArgs & { event: HumanEvent | ErrorActorEvent }, params: Lanes & { step: StepId }) => ({
        blocked: {
          step: params.lanes.find((lane) => stepStateOf(context, lane).laneEnd === undefined) ?? params.step,
          reason: event.type === 'block' ? event.reason : 'error' in event ? messageOf(event.error) : '',
          ...(event.type === 'block' && event.byFeature === true && { byFeature: true as const }),
        },
        resume: params.step,
      }),
    ),
    failGate: assign(({ context, event }: LaneArgs & { event: HumanEvent }, params: LaneParams) => {
      const error = event.type === 'gate.changesRequested' ? event.feedback : undefined
      const history = withAttempt(context, {
        step: params.step,
        outcome: { result: 'failed', decisions: [] },
      })
      return {
        history,
        steps: withStepState(context, {
          step: params.step,
          last: { result: 'failed' as const, decisions: [], ...(error !== undefined && { error }) },
          failures: [
            {
              step: { id: params.step, attempt: nextAttempt(context, params.step) },
              ...(error !== undefined && { error }),
            },
          ],
        }),
      }
    }),
    forwardLaneFailure: assign(({ context }: LaneArgs, params: LaneParams & { lane: StepId } & Exhausted) => {
      const { last } = stepStateOf(context, params.step)
      return {
        steps: withStepState(context, {
          step: params.lane,
          failures: [
            {
              step: { id: params.step, attempt: currentAttempt(context, params.step) },
              ...(last?.failureClass !== undefined && { class: last.failureClass }),
              ...(last?.error !== undefined && { error: last.error }),
              ...(params.exhausted === true && { exhausted: true as const }),
            },
          ],
        }),
      }
    }),
    clearLaneFailure: assign(({ context }: LaneArgs, params: { lane: StepId }) => ({
      steps: withStepState(context, { step: params.lane, failures: undefined }),
    })),
    forwardFailures: assign(({ context }: LaneArgs, params: Lanes & Exhausted) => {
      const failures = params.lanes
        .flatMap((lane) => {
          const state = stepStateOf(context, lane)
          return state.laneEnd === 'failed' ? (state.failures ?? []) : []
        })
        .map((failure) => (params.exhausted === true ? { ...failure, exhausted: true as const } : failure))
      return { failures: failures.length === 0 ? undefined : failures }
    }),
    handFeedback: assign(({ context }: LaneArgs, params: { leaves: StepId[]; to: StepId }) => {
      const given = params.leaves.map((step) => stepStateOf(context, step).feedback).find((text) => text !== undefined)
      return given === undefined ? {} : { steps: withStepState(context, { step: params.to, feedback: given }) }
    }),
  },
}
