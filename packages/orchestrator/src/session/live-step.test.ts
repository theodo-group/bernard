import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { idleRunner } from '#orchestrator/ports.ts'
import { launch } from '#orchestrator/record/record.ts'
import { runStep } from './live-step.ts'

describe('a step a stopped run started, that the runner cannot rejoin', () => {
  it('settles its record until its crash is written, then throws', async () => {
    let write = () => {}
    const run = launch(
      {
        feature: id.FEATURE,
        naming: DEFAULT_BRANCH_NAMING,
        runner: idleRunner,
        append: () =>
          new Promise<void>((resolve) => {
            write = resolve
          }),
      },
      { start: { name: 'bugfix', pipeline: aPipeline() }, records: undefined },
    )

    const crashed = runStep(run, {
      ref: anAttemptRef({ step: id.defaultStep('implement') }),
      work: undefined,
      signal: undefined,
    })
    const settled = crashed.catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(run.settling()).toEqual(['01'])
    write()

    await expect(crashed).rejects.toThrow('the run stopped while the step ran')
    await settled
    expect(run.settling()).toEqual([])
  })
})
