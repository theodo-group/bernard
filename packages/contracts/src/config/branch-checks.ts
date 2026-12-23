import { FeatureName, TicketId } from '#contracts/ids.ts'
import { declaredPipelines } from '#contracts/pipeline/core-pipelines.ts'
import { type BranchNaming, branchNamingOf } from './branch-naming.ts'
import type { CheckedConfig, Issue } from './config-checks.ts'

export const clashes = (branch: string, code: string) =>
  branch === code || branch.startsWith(`${code}/`) || code.startsWith(`${branch}/`)

// Warning: the rules of `git check-ref-format --branch`, which no git runs here to check.
export const isRefName = (name: string) =>
  !/[\p{Cc} ~^:?*[\\]|\.\.|@\{|\/\/|^[/.-]|\/\.|[/.]$|\.lock$|\.lock\/|^@$/u.test(name)

const SAMPLE = { feature: FeatureName.parse('372'), slug: 'x', ticket: TicketId.parse('01') }

const placeholderIssue = (template: string, last: string) => {
  const count = (placeholder: string) => template.split(placeholder).length - 1
  if (count('{feature}') !== 1) {
    return 'must hold {feature} once'
  }
  if (count(last) !== 1 || !template.endsWith(last)) {
    return `must end with ${last}, which it holds once`
  }
  return undefined
}

const ticketCollision = (naming: BranchNaming, { feature, ticket }: { feature: FeatureName; ticket: TicketId }) => {
  const ticketBranch = naming.ticketBranch(feature, ticket)
  const unnamedFeatureBranch = naming.featureBranch(feature)
  if (naming.branchSlug(feature, ticketBranch) !== undefined || ticketBranch === unnamedFeatureBranch) {
    return `"${ticketBranch}", which cannot be told from the feature's branch (${naming.featureBranchGlob(feature)})`
  }
  if (ticketBranch.startsWith(`${unnamedFeatureBranch}/`) || unnamedFeatureBranch.startsWith(`${ticketBranch}/`)) {
    return `"${ticketBranch}", which cannot sit beside the unnamed feature branch "${unnamedFeatureBranch}"`
  }
  return undefined
}

export const branchesIssues = (config: CheckedConfig, issue: Issue) => {
  const { branches } = config
  const naming = branchNamingOf(branches)
  const kinds = [
    { kind: 'feature', last: '{slug}' },
    { kind: 'ticket', last: '{ticket}' },
  ] as const
  let valid = true
  for (const { kind, last } of kinds) {
    const problem = placeholderIssue(branches[kind], last)
    if (problem !== undefined) {
      issue(`"${branches[kind]}": the ${kind} branch ${problem}`, ['branches', kind])
      valid = false
    }
  }
  if (!valid) {
    return
  }
  const { feature, slug, ticket } = SAMPLE
  const names = {
    feature: [naming.featureBranch(feature, slug), naming.featureBranch(feature)],
    ticket: [naming.ticketBranch(feature, ticket)],
  }
  const baseBranches = Object.values(declaredPipelines(config.pipelines)).map((pipeline) => pipeline.baseBranch)
  for (const kind of ['feature', 'ticket'] as const) {
    const name = names[kind].find((candidate) => !isRefName(candidate))
    if (name !== undefined) {
      issue(`"${branches[kind]}" renders "${name}", which is not a name git takes for a branch`, ['branches', kind])
      valid = false
      continue
    }
    const base = baseBranches.find((candidate) => names[kind].some((rendered) => clashes(rendered, candidate)))
    if (base !== undefined) {
      issue(`"${branches[kind]}" renders a branch that holds or sits beside the base branch "${base}"`, [
        'branches',
        kind,
      ])
      valid = false
    }
  }
  if (!valid) {
    return
  }
  const unnamed = naming.featureBranch(feature)
  const named = naming.featureBranch(feature, slug)
  if (named.startsWith(`${unnamed}/`)) {
    issue(
      `"${branches.feature}" renders the unnamed feature branch "${unnamed}" as a folder of the named one "${named}", which git cannot hold together: end the template with a separator other than "/" before {slug}`,
      ['branches', 'feature'],
    )
    return
  }
  if (unnamed === naming.featureBranchPrefix(feature)) {
    issue(
      `"${branches.feature}" renders the unnamed feature branch "${unnamed}" as the start of the named one "${named}", so the branches of the feature cannot be told from other features': put a separator ("-", "." or "_") between {feature} and {slug}`,
      ['branches', 'feature'],
    )
    return
  }
  const collision = ticketCollision(naming, { feature, ticket })
  if (collision !== undefined) {
    issue(
      `"${branches.ticket}" renders ${collision}: give the ticket branch a name apart from the feature's branches`,
      ['branches', 'ticket'],
    )
  }
}
