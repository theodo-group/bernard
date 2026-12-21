import type { StepId } from '@bernard/contracts/ids'
import { assign } from 'xstate'
import type { SharedImplementation } from '#orchestrator/step/implementations.ts'
import type { StepContext } from '#orchestrator/step/step.ts'

export type FailureBudgetContext = StepContext & {
  failureCounts: Record<StepId, number>
  exhausted: StepId[]
}

export const failureBudgetImplementations: {
  guards: Record<string, SharedImplementation>
  actions: Record<string, SharedImplementation>
} = {
  guards: {
    failuresLeft: ({ context }: { context: FailureBudgetContext }, params: { step: StepId; max: number }) =>
      (context.failureCounts[params.step] ?? 0) < params.max,
  },
  actions: {
    countFailure: assign({
      failureCounts: ({ context }: { context: FailureBudgetContext }, params: { step: StepId }) => ({
        ...context.failureCounts,
        [params.step]: (context.failureCounts[params.step] ?? 0) + 1,
      }),
    }),
    refillFailures: assign({
      failureCounts: ({ context }: { context: FailureBudgetContext }, params: { step?: StepId }) => {
        const step = params.step ?? context.blocked?.step ?? context.failures?.[0]?.step.id
        return Object.fromEntries(Object.entries(context.failureCounts).filter(([name]) => name !== step))
      },
    }),
    recordExhausted: assign({
      exhausted: ({ context }: { context: FailureBudgetContext }, params: { step: StepId }) => [
        ...context.exhausted,
        params.step,
      ],
    }),
  },
}
