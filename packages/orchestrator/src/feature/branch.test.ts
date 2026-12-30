import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { perTicketBaseBranch, ticketBaseBranch } from './branch.ts'

const pipeline = (baseBranch: string, pullRequests: string) => aPipeline({ baseBranch, delivery: { pullRequests } })

describe('the branch a ticket merges into', () => {
  it.each(['main', 'develop'])('is the base branch %s under per-ticket', (baseBranch) => {
    expect(perTicketBaseBranch(pipeline(baseBranch, 'per-ticket'))).toBe(baseBranch)
  })

  it('is none under per-feature', () => {
    expect(perTicketBaseBranch(pipeline('main', 'per-feature'))).toBeUndefined()
  })
})

describe('the branch a ticket starts from', () => {
  const of = (pullRequests: string) =>
    ticketBaseBranch({
      feature: id.FEATURE,
      slug: 'pay-invoices',
      pipeline: pipeline('develop', pullRequests),
      naming: DEFAULT_BRANCH_NAMING,
    })

  it('is the feature’s branch under per-feature', () => {
    expect(of('per-feature')).toBe('feat/invoices-pay-invoices')
  })

  it('is the pipeline’s base branch under per-ticket', () => {
    expect(of('per-ticket')).toBe('develop')
  })
})
