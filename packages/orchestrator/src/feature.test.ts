import { fakeRunner } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { describe, expect, it } from 'vitest'
import { createFeatureMachine } from '#orchestrator/feature.ts'

describe('the feature machine', () => {
  const scoped = aPipeline({ scopes: { implement: { write: ['src/**'] } } })

  it('refuses a pipeline with scopes when the runner cannot read the working copy', () => {
    const { runner } = fakeRunner()
    expect(() => createFeatureMachine(scoped, { runner })).toThrow('write scopes')
  })

  it('accepts a runner that cannot read the working copy when the pipeline declares no write scope', () => {
    const { runner } = fakeRunner()
    expect(() => createFeatureMachine(aPipeline(), { runner })).not.toThrow()
  })
})
