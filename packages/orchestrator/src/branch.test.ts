import { aPipeline } from '@bernard/testing/feature'
import { describe, expect, it } from 'vitest'
import { perTicketBaseBranch } from '#orchestrator/branch.ts'

describe('the branch an unstacked ticket merges into', () => {
  const pipeline = (baseBranch: string, pullRequests: string) => aPipeline({ baseBranch, delivery: { pullRequests } })

  it.each(['main', 'develop'])('is the base branch %s under per-ticket', (baseBranch) => {
    expect(perTicketBaseBranch(pipeline(baseBranch, 'per-ticket'))).toBe(baseBranch)
  })

  it('is none under per-feature', () => {
    expect(perTicketBaseBranch(pipeline('main', 'per-feature'))).toBeUndefined()
  })
})
