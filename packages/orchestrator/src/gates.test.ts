import { StepId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { gate } from '#orchestrator/gates.ts'

const step = StepId.parse('human-review')
const feedbackFor = StepId.parse('implement')

describe('a gate', () => {
  it('passes on an approval or a merge, and sends the changes requested back with the feedback for that state', () => {
    expect(gate({ step, policy: 'block', onPass: 'DONE', changes: { to: 'implement', feedbackFor } })).toEqual({
      meta: { kind: 'gate' },
      on: {
        'gate.approved': { target: 'DONE', actions: 'clearFeedback' },
        'pr.merged': { target: 'DONE', actions: ['clearFeedback'] },
        'gate.changesRequested': {
          target: 'implement',
          actions: { type: 'recordFeedback', params: { step: 'implement' } },
        },
      },
    })
  })

  it('gives the feedback to the step feedbackFor names', () => {
    expect(gate({ step, policy: 'block', onPass: 'DONE', changes: { to: 'generating', feedbackFor } })).toMatchObject({
      on: {
        'gate.changesRequested': {
          target: 'generating',
          actions: { type: 'recordFeedback', params: { step: feedbackFor } },
        },
      },
    })
  })

  it('leaves a change request to the team when it names no step to send it to', () => {
    const node = gate({ step, policy: 'block', onPass: 'DONE' })

    expect(node.on).not.toHaveProperty('gate.changesRequested')
  })

  it('runs the onMerge actions after clearFeedback on a merge only', () => {
    expect(gate({ step, policy: 'block', onPass: 'DONE', onMerge: ['recordMerge'] })).toMatchObject({
      on: {
        'gate.approved': { actions: 'clearFeedback' },
        'pr.merged': { actions: ['clearFeedback', 'recordMerge'] },
      },
    })
  })

  it('approves itself and logs it under decide-and-log', () => {
    expect(gate({ step, policy: 'decide-and-log', onPass: 'DONE', changes: { to: 'implement', feedbackFor } })).toEqual(
      {
        always: {
          target: 'DONE',
          description: 'decide-and-log',
          actions: [{ type: 'logAutoApproval', params: { step } }, 'clearFeedback'],
        },
      },
    )
  })
})
