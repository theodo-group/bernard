import { describe, expect, it } from 'vitest'
import { FeatureName, TicketId } from '#contracts/ids.ts'
import { branchNamingOf, DEFAULT_BRANCH_NAMING } from './branch-naming.ts'

const feature = FeatureName.parse('372')
const ticket = TicketId.parse('01')
const custom = branchNamingOf({ feature: 'feat/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' })

describe('the branch names', () => {
  it.each([
    {
      what: 'a named feature branch',
      actual: DEFAULT_BRANCH_NAMING.featureBranch(feature, 'x'),
      expected: 'feat/372-x',
    },
    { what: 'the unnamed feature branch', actual: DEFAULT_BRANCH_NAMING.featureBranch(feature), expected: 'feat/372' },
    { what: 'a ticket branch', actual: DEFAULT_BRANCH_NAMING.ticketBranch(feature, ticket), expected: 'ticket/372-01' },
    {
      what: 'the ticket branch prefix',
      actual: DEFAULT_BRANCH_NAMING.ticketBranchPrefix(feature),
      expected: 'ticket/372-',
    },
    { what: 'the feature glob', actual: DEFAULT_BRANCH_NAMING.featureBranchGlob(feature), expected: 'feat/372-*' },
  ])('default to ADR-0029 for $what', ({ actual, expected }) => {
    expect(actual).toBe(expected)
  })

  it.each([
    { what: 'a named feature branch', actual: custom.featureBranch(feature, 'x'), expected: 'feat/372_x' },
    { what: 'a ticket branch', actual: custom.ticketBranch(feature, ticket), expected: 'feat/372.01' },
    { what: 'the ticket branch prefix', actual: custom.ticketBranchPrefix(feature), expected: 'feat/372.' },
    { what: 'the feature glob', actual: custom.featureBranchGlob(feature), expected: 'feat/372_*' },
  ])('follow the templates for $what', ({ actual, expected }) => {
    expect(actual).toBe(expected)
  })

  it.each(['abc-', 'a$&b', "x$'"])('keep the whole name of the feature %s in its branches', (name) => {
    const named = FeatureName.parse(name)
    expect(DEFAULT_BRANCH_NAMING.featureBranch(named)).toBe(`feat/${name}`)
    expect(DEFAULT_BRANCH_NAMING.featureBranch(named, 'x')).toBe(`feat/${name}-x`)
  })

  it.each([
    ['feat/{feature}-{slug}', 'feat/372'],
    ['feat/{feature}/{slug}', 'feat/372'],
    ['{feature}.{slug}', '372'],
    ['feat/{feature}_{slug}', 'feat/372'],
  ])('cut the unnamed feature branch of %s at the slug: %s', (template, unnamed) => {
    expect(branchNamingOf({ feature: template, ticket: 'x/{feature}.{ticket}' }).featureBranch(feature)).toBe(unnamed)
  })

  it.each([
    { what: 'default', naming: DEFAULT_BRANCH_NAMING },
    { what: 'custom', naming: custom },
  ])('read the slug back from a named feature branch of the $what templates', ({ naming }) => {
    expect(naming.branchSlug(feature, naming.featureBranch(feature, 'my-slug'))).toBe('my-slug')
  })

  it('tell the named branch of a feature from the unnamed one of a feature numbered after it', () => {
    const nightly = FeatureName.parse('nightly')
    const numbered = DEFAULT_BRANCH_NAMING.featureBranch(FeatureName.parse('nightly-2'))
    expect(DEFAULT_BRANCH_NAMING.isNamedFeatureBranch(nightly, numbered)).toBe(false)
    expect(DEFAULT_BRANCH_NAMING.isNamedFeatureBranch(nightly, 'feat/nightly-2-factor')).toBe(true)
    expect(DEFAULT_BRANCH_NAMING.isNamedFeatureBranch(nightly, 'feat/nightly')).toBe(false)
  })

  it.each([
    { what: 'the unnamed branch', branch: 'feat/372' },
    { what: 'a branch with an empty slug', branch: 'feat/372_' },
    { what: 'a ticket branch', branch: 'feat/372.01' },
    { what: 'a branch of another feature', branch: 'feat/373_x' },
  ])('read no slug from $what', ({ branch }) => {
    expect(custom.branchSlug(feature, branch)).toBeUndefined()
  })
})
