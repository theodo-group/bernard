import { ActorId } from '@bernard/contracts/actor-id'
import { branchNamingOf } from '@bernard/contracts/config/branch-naming'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { adoptFeatureBranch, branchesOf } from './workspace-branch.ts'

describe('the workspace of a feature whose branch another checkout named', () => {
  it('finds the named branch on the remote with the glob of the configured template', () => {
    const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feature/{feature}.{ticket}' })

    const script = adoptFeatureBranch(naming, FeatureName.parse('372'))

    expect(script).toContain(`= 'feature/372' ] || exit 0`)
    expect(script).toContain(`git ls-remote --heads origin 'feature/372_*'`)
  })
})

describe('the branches of a Coder workspace of a project that names its branches', () => {
  const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' })
  const feature = FeatureName.parse('372')

  it('puts a ticket’s workspace on the configured ticket branch', () => {
    expect(branchesOf(naming, { actorId: ActorId.forTicket(feature, TicketId.parse('02')) })).toMatchObject({
      branch: 'feat/372.02',
    })
  })

  it('puts a feature’s workspace on its unnamed branch of the configured template', () => {
    expect(branchesOf(naming, { actorId: new ActorId(feature) })).toMatchObject({ branch: 'feature/372' })
  })
})
