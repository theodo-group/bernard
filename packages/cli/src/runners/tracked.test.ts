import { fakeWorkingCopy } from '@bernard/testing/doubles'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { tracked } from './tracked.ts'

describe('a tracked runner', () => {
  it('passes the working copy’s holdsCheckpoint and its timeouts through', async () => {
    const request = aStepRequest()
    const { workingCopy } = fakeWorkingCopy({}, { holdsCheckpoint: false })
    const seen: unknown[][] = []
    const unused = async () => {
      throw new Error('unused')
    }
    const runner = tracked({
      run: unused,
      rejoin: unused,
      stopAttached: unused,
      prepare: unused,
      release: unused,
      park: unused,
      releaseFeature: unused,
      parkFeature: unused,
      packFiles: unused,
      placeFile: unused,
      publishDocuments: unused,
      readyWorkingCopy: unused,
      readTicketFile: unused,
      discard: unused,
      restartFeature: unused,
      featureSlug: unused,
      workingCopy: {
        ...workingCopy,
        changedSince: async (...args) => {
          seen.push(args)
          return []
        },
        restore: async (...args) => {
          seen.push(args)
        },
      },
    })

    await expect(runner.workingCopy?.holdsCheckpoint(request, 'abc')).resolves.toBe(false)
    await runner.workingCopy?.changedSince(request, { checkpoint: 'abc', timeout: 60_000 })
    await runner.workingCopy?.restore(request, { checkpoint: 'abc', paths: ['a.ts'], timeout: 60_000 })

    expect(seen).toEqual([
      [request, { checkpoint: 'abc', timeout: 60_000 }],
      [request, { checkpoint: 'abc', paths: ['a.ts'], timeout: 60_000 }],
    ])
  })
})
