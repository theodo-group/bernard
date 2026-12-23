import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { leftOnFatal } from './left-on-fatal.ts'
import type { Runner } from './runner.ts'

const failing = (error: Error): Runner => {
  const fail = async () => {
    throw error
  }
  return {
    run: fail,
    rejoin: fail,
    stopAttached: fail,
    prepare: fail,
    release: fail,
    park: fail,
    releaseFeature: fail,
    parkFeature: fail,
    packFiles: fail,
    placeFile: fail,
    publishDocuments: fail,
    readyWorkingCopy: fail,
    readTicketFile: fail,
    discard: fail,
    restartFeature: fail,
    featureSlug: fail,
    workingCopy: {
      checkpoint: fail,
      holdsCheckpoint: fail,
      changedSince: fail,
      restore: fail,
      saveOutside: fail,
      applyPatch: fail,
    },
  }
}

const SETTLED_WITHIN = 50

const settles = (work: Promise<unknown>) =>
  Promise.race([
    work.then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SETTLED_WITHIN)),
  ])

describe('a runner that leaves its steps on a fatal error', () => {
  it('leaves a step that fails once the run holds a fatal error, neither crashed nor passed', async () => {
    const timeout = new Error("339-01's agent is not ready within 5 min")
    const runner = leftOnFatal(failing(timeout), () => timeout)

    expect(await settles(runner.run(aStepRequest(), {}))).toBe(false)
    expect(await settles(runner.rejoin(aStepRequest(), {}))).toBe(false)
  })

  it('fails a working copy operation even once the run holds a fatal error, so the step restores its files', async () => {
    const leak = new Error('a secret in packages/app/.env')
    const runner = leftOnFatal(failing(leak), () => leak)

    await expect(runner.workingCopy?.saveOutside(aStepRequest(), { checkpoint: 'abc', paths: [] })).rejects.toBe(leak)
  })

  it('crashes a step that fails while the run holds no fatal error', async () => {
    const runner = leftOnFatal(failing(new Error('the session exited 1')), () => undefined)

    await expect(runner.run(aStepRequest(), {})).rejects.toThrow('the session exited 1')
  })
})
