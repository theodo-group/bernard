import { branchNamingOf } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { isMovedBase, nameFeatureBranch, onAFeatureOrTicketBranch } from './push-scripts.ts'

describe('telling a moved branch from another refusal of a push', () => {
  it.each([
    ' ! [rejected] HEAD -> feat/x (non-fast-forward)',
    ' ! [rejected] HEAD -> feat/x (fetch first)',
    " ! [remote rejected] HEAD -> feat/x (cannot lock ref 'refs/heads/feat/x': is at a but expected b)",
    ' ! [remote rejected] HEAD -> feat/x (failed to update ref)',
  ])('takes %s for a branch that moved', (stderr) => {
    expect(isMovedBase(stderr)).toBe(true)
  })

  it('takes a protection of the branch for another refusal', () => {
    expect(isMovedBase('protected branch')).toBe(false)
  })
})

describe('the push scripts of a project that names its branches', () => {
  const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' })
  const feature = FeatureName.parse('372')

  it('guards the push with the configured prefixes of the feature and of its tickets', () => {
    const script = onAFeatureOrTicketBranch(naming, feature)

    expect(script).toContain(`in 'feature/372'|'feature/372_'*|'feat/372.'*)`)
    expect(script).not.toContain('ticket/')
  })

  it('names the feature branch from the configured template', () => {
    expect(nameFeatureBranch(naming, { feature, slug: 'branch-names' })).toEqual([
      `if [ "$(git branch --show-current)" = 'feature/372' ]; then git branch -m 'feature/372_branch-names'; fi`,
    ])
  })

  it('names no branch while the feature has no slug', () => {
    expect(nameFeatureBranch(naming, { feature, slug: undefined })).toEqual([])
  })
})
