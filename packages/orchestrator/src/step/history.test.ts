import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { stepStateOf, withStepState } from '#orchestrator/step/state.ts'
import type { StepContext } from '#orchestrator/step/step.ts'
import { currentAttempt, nextAttempt, withAttempt } from './history.ts'

const implement = id.defaultStep('implement')
const validate = id.defaultStep('validate')

const aContext = (override: Partial<StepContext> = {}): StepContext => ({
  actorId: new ActorId(id.FEATURE),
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
      actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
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

describe('the number of an attempt', () => {
  const implementFailedTwice = aContext({
    history: [
      { step: implement, attempt: 1, result: 'failed' },
      { step: validate, attempt: 1, result: 'failed' },
      { step: implement, attempt: 2, result: 'failed' },
    ],
  })

  it('numbers the next attempt of a step nothing ran yet 1', () => {
    expect(nextAttempt(implementFailedTwice, id.defaultStep('human-review'))).toBe(1)
  })

  it('numbers the next attempt of a step after n recorded attempts n + 1', () => {
    expect(nextAttempt(implementFailedTwice, implement)).toBe(3)
  })

  it('numbers the current attempt of a step nothing ran yet 0', () => {
    expect(currentAttempt(implementFailedTwice, id.defaultStep('human-review'))).toBe(0)
  })

  it('numbers the current attempt of a step after n recorded attempts n', () => {
    expect(currentAttempt(implementFailedTwice, implement)).toBe(2)
  })

  it('counts apart the attempts two tickets record of the same step', () => {
    const history: StepContext['history'] = [
      { step: implement, ticket: id.FIRST_TICKET, attempt: 1, result: 'failed' },
      { step: implement, ticket: id.SECOND_TICKET, attempt: 1, result: 'failed' },
      { step: implement, ticket: id.SECOND_TICKET, attempt: 2, result: 'failed' },
      { step: implement, ticket: id.SECOND_TICKET, attempt: 3, result: 'passed' },
    ]
    const first = aContext({ actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), history })
    const second = aContext({ actorId: ActorId.forTicket(id.FEATURE, id.SECOND_TICKET), history })

    expect([currentAttempt(first, implement), nextAttempt(first, implement)]).toEqual([1, 2])
    expect([currentAttempt(second, implement), nextAttempt(second, implement)]).toEqual([3, 4])
  })

  it('counts apart the attempts of the feature and of a ticket at the same step', () => {
    const context = aContext({
      history: [
        { step: implement, attempt: 1, result: 'passed' },
        { step: implement, ticket: id.FIRST_TICKET, attempt: 1, result: 'failed' },
        { step: implement, ticket: id.FIRST_TICKET, attempt: 2, result: 'failed' },
      ],
    })

    expect([currentAttempt(context, implement), nextAttempt(context, implement)]).toEqual([1, 2])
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
