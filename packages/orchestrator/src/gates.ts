import type { StepId } from '@bernard/contracts/ids'
import type { GatePolicy } from '@bernard/contracts/step/step'
import type { NodeConfig } from './node.ts'

/**
 * A gate, where a human decides: approving or merging passes it to `onPass`. With `changes`, a change
 * request sends the step back to the state `changes.to`, with the feedback for `changes.feedbackFor`.
 * `onMerge` lists the actions a merge runs after `clearFeedback`.
 */
export function gate(options: {
  step: StepId
  policy: GatePolicy
  onPass: string
  changes?: { to: string; feedbackFor: StepId } | undefined
  onMerge?: string[] | undefined
}): NodeConfig {
  const { step, policy, onPass, changes, onMerge = [] } = options
  if (policy === 'decide-and-log') {
    return autoApproved(step, onPass)
  }
  return {
    meta: { kind: 'gate' },
    on: {
      'gate.approved': { target: onPass, actions: 'clearFeedback' },
      'pr.merged': { target: onPass, actions: ['clearFeedback', ...onMerge] },
      ...(changes !== undefined && {
        'gate.changesRequested': {
          target: changes.to,
          actions: recordFeedback(changes.feedbackFor),
        },
      }),
    },
  }
}

const recordFeedback = (step: StepId) => ({ type: 'recordFeedback', params: { step } })

function autoApproved(step: StepId, target: string): NodeConfig {
  return {
    always: {
      target,
      description: 'decide-and-log',
      actions: [{ type: 'logAutoApproval', params: { step } }, 'clearFeedback'],
    },
  }
}
