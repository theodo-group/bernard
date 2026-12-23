import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { checkoutOf } from './checkout.ts'

const feature = new ActorId(id.FEATURE)
const ticket = ActorId.forTicket(id.FEATURE, id.SECOND_TICKET)
const context = (pullRequests = 'per-feature') => ({
  naming: DEFAULT_BRANCH_NAMING,
  pipeline: aPipeline({ baseBranch: 'develop', delivery: { pullRequests } }),
  slug: 'csv',
})

describe('the checkout of an actor', () => {
  it("is the feature's branch, from the pipeline's base branch", () => {
    expect(checkoutOf({ ...context(), actorId: feature })).toEqual({
      actorId: feature,
      branch: 'feat/invoices-csv',
      baseBranch: 'develop',
    })
  })

  it.each([
    { from: "its feature's branch", given: context(), baseBranch: 'feat/invoices-csv' },
    { from: "the pipeline's base branch under per-ticket", given: context('per-ticket'), baseBranch: 'develop' },
    {
      from: 'the branch of the ticket it stacks on',
      given: { ...context('per-ticket'), stackOn: id.FIRST_TICKET },
      baseBranch: 'ticket/invoices-01',
    },
  ])("is a ticket's branch, from $from", ({ given, baseBranch }) => {
    expect(checkoutOf({ ...given, actorId: ticket })).toEqual({
      actorId: ticket,
      branch: 'ticket/invoices-02',
      baseBranch,
    })
  })
})
