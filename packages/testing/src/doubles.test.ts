import { StepId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { fakeRunner, fakeWorkingCopy, pendingRunner } from './doubles.ts'
import { aStepRequest } from './step.ts'

describe('fakeRunner', () => {
  const resultOf = async (script: Parameters<typeof fakeRunner>[0], request = aStepRequest()) =>
    (await fakeRunner(script).runner.run(request)).outcome.result

  it('plays the outcome scripted for the whole step id', async () => {
    await expect(resultOf({ 'review--validate': [{ result: 'failed' }] })).resolves.toBe('failed')
  })

  it('plays the outcome scripted for the part of the step id after the last separator', async () => {
    await expect(resultOf({ validate: [{ result: 'failed' }] })).resolves.toBe('failed')
  })

  it('plays the outcome scripted for the ticket first', async () => {
    await expect(resultOf({ '01:validate': [{ result: 'blocked' }], validate: [{ result: 'failed' }] })).resolves.toBe(
      'blocked',
    )
  })

  it('does not play the outcome scripted for the skill the step runs', async () => {
    await expect(resultOf({ checks: [{ result: 'failed' }] })).resolves.toBe('passed')
  })
})

describe('pendingRunner', () => {
  it('passes a report step at once, and keeps another step running', async () => {
    const { runner, started } = pendingRunner()

    await expect(runner.run(aStepRequest({ step: StepId.parse('report') }))).resolves.toMatchObject({
      outcome: { result: 'passed' },
    })
    void runner.run(aStepRequest())
    expect([started('report'), started('review--validate')]).toEqual([0, 1])
  })
})

describe('fakeWorkingCopy', () => {
  const request = aStepRequest()

  it('throws on the first changedSince calls it is scripted to, then answers', async () => {
    const { workingCopy } = fakeWorkingCopy({ [request.step]: [['a.ts']] }, { changedSinceThrows: 2 })

    await expect(workingCopy.changedSince(request, { checkpoint: 'start' })).rejects.toThrow('git failed')
    await expect(workingCopy.changedSince(request, { checkpoint: 'start' })).rejects.toThrow('git failed')
    await expect(workingCopy.changedSince(request, { checkpoint: 'start' })).resolves.toEqual(['a.ts'])
  })

  it('answers holdsCheckpoint with the scripted value, true by default', async () => {
    await expect(fakeWorkingCopy({}).workingCopy.holdsCheckpoint(request, 'start')).resolves.toBe(true)
    await expect(
      fakeWorkingCopy({}, { holdsCheckpoint: false }).workingCopy.holdsCheckpoint(request, 'start'),
    ).resolves.toBe(false)
  })
})
