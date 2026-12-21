import type { StepId } from '@bernard/contracts/ids'
import type { NodeConfig } from './node.ts'

/** An interactive step: it waits for the human to finish it in their own harness, then passes. Nothing reviews it. */
export function interactiveNode({ step, onPass }: { step: StepId; onPass: string }): NodeConfig {
  return {
    initial: 'with-human',
    states: {
      'with-human': {
        meta: { kind: 'gate' },
        entry: { type: 'enterStep', params: { step } },
        on: {
          'step.completed': { target: 'completed', actions: { type: 'recordCompletion', params: { step } } },
        },
      },
      completed: { type: 'final' },
    },
    onDone: { target: onPass, actions: { type: 'refillFailures', params: { step } } },
  }
}
