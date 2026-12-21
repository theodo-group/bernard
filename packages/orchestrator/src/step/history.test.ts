import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { withAttempt } from '#orchestrator/step/history.ts'
import { stepStateOf, withStepState } from '#orchestrator/step/state.ts'
import type { StepContext } from '#orchestrator/step/step.ts'

const implement = id.defaultStep('implement')
const validate = id.defaultStep('validate')

const aContext = (override: Partial<StepContext> = {}): StepContext => ({
  feature: id.FEATURE,
  naming: DEFAULT_BRANCH_NAMING,
  pipeline: aPipeline(),
  steps: {},
  allowed: [],
  decisions: [],
  history: [],
  ...override,
})

describe('the history of a step', () => {
  it('numbers the first attempt of a step 1 and appends it to the history', () => {
    const history = withAttempt(aContext(), { step: implement, outcome: anOutcome() })

    expect(history).toEqual([{ step: implement, attempt: 1, result: 'passed' }])
  })

  it('counts only the attempts of the same step of the same ticket', () => {
    const context = aContext({
      ticket: id.FIRST_TICKET,
      history: [
        { step: implement, ticket: id.FIRST_TICKET, attempt: 1, result: 'failed' },
        { step: implement, ticket: id.SECOND_TICKET, attempt: 1, result: 'passed' },
        { step: validate, ticket: id.FIRST_TICKET, attempt: 1, result: 'passed' },
      ],
    })

    const history = withAttempt(context, { step: implement, outcome: anOutcome() })

    expect(history).toHaveLength(4)
    expect(history.at(-1)).toEqual({ step: implement, ticket: id.FIRST_TICKET, attempt: 2, result: 'passed' })
  })

  it('keeps the failure class of a failed outcome', () => {
    const history = withAttempt(aContext(), {
      step: implement,
      outcome: anOutcome({ result: 'failed', failureClass: 'checks-red' }),
    })

    expect(history.at(-1)).toEqual({ step: implement, attempt: 1, result: 'failed', failureClass: 'checks-red' })
  })
})

describe('the state of a step', () => {
  it('holds a state of its own for each step, apart from the others', () => {
    const context = aContext()
    const steps = withStepState(
      { steps: withStepState(context, { step: implement, crashes: 2 }) },
      { step: validate, error: 'red' },
    )

    expect(stepStateOf({ steps }, implement)).toEqual({ crashes: 2 })
    expect(stepStateOf({ steps }, validate)).toEqual({ crashes: 0, error: 'red' })
  })

  it('gives a step nothing ran yet a state with no crash', () => {
    expect(stepStateOf(aContext(), implement)).toEqual({ crashes: 0 })
  })
})
