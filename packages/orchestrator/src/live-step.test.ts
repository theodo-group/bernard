import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { runStep } from '#orchestrator/live-step.ts'
import { recordReplay } from '#orchestrator/record/replay.ts'

describe('a step a stopped run started, that the runner cannot rejoin', () => {
  it('settles its record until its crash is written, then throws', async () => {
    let write = () => {}
    const replay = recordReplay(undefined, {
      feature: id.FEATURE,
      pipeline: aPipeline(),
      observing: false,
      actor: () => {
        throw new Error('no actor')
      },
      append: () =>
        new Promise<void>((resolve) => {
          write = resolve
        }),
    })

    const crashed = runStep(replay, {
      name: '01',
      at: { step: id.defaultStep('implement'), attempt: 1 },
      work: undefined,
      signal: undefined,
    })
    const settled = crashed.catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect([...replay.settling]).toEqual(['01'])
    write()

    await expect(crashed).rejects.toThrow('the run stopped while the step ran')
    await settled
    expect([...replay.settling]).toEqual([])
  })
})
