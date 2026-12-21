import { describe, expect, it } from 'vitest'
import { fakeWorkingCopy } from './doubles.ts'
import { aStepRequest } from './step.ts'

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
