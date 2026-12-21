import { assign } from 'xstate'
import type { StepParams } from './step/guards.ts'
import { interrupted } from './step/history.ts'
import type { SharedImplementation } from './step/implementations.ts'
import { stepStateOf } from './step/state.ts'
import type { StepContext } from './step/step.ts'

type OnEvent = { context: StepContext; event: { type: string } }

export const freshStartImplementations: { actions: Record<string, SharedImplementation> } = {
  actions: {
    // Warning: a fresh start drops the session's result: the attempt is counted, so that the next run is `#n+1`.
    countInterrupted: assign(({ context, event }: OnEvent, params: StepParams) =>
      event.type === 'fresh' ? { history: interrupted(context, params.step) } : {},
    ),
    // Warning: a fresh start leaving a step that holds a session whose attempt is not counted yet counts it too.
    countHeldInterrupted: assign(({ context, event }: OnEvent, params: StepParams) =>
      event.type === 'fresh' && stepStateOf(context, params.step).session !== undefined
        ? { history: interrupted(context, params.step) }
        : {},
    ),
  },
}
