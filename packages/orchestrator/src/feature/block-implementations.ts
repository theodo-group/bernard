import { assign } from 'xstate'
import type { Human, StepParams } from '#orchestrator/step/guards.ts'
import { interrupted } from '#orchestrator/step/history.ts'
import type { SharedImplementation } from '#orchestrator/step/implementations.ts'
import { withStepState } from '#orchestrator/step/state.ts'

const blockedBy = {
  blocked: ({ event }: Human<'block'>, params: StepParams) => ({
    step: params.step,
    reason: event.reason,
    ...(event.byFeature === true && { byFeature: true as const }),
  }),
  resume: (_: unknown, params: StepParams) => params.step,
}

export const blockImplementations: { actions: Record<string, SharedImplementation> } = {
  actions: {
    park: assign(blockedBy),
    // The session's result is discarded: the attempt is counted, so that the next run is `#n+1`.
    parkRunning: assign(({ context, event }: Human<'block'>, params: StepParams) => ({
      blocked: blockedBy.blocked({ context, event }, params),
      resume: blockedBy.resume(undefined, params),
      steps: withStepState(context, { step: params.step, last: undefined, session: undefined }),
      history: interrupted(context, params.step),
    })),
    unpark: assign({ blocked: undefined }),
  },
}
