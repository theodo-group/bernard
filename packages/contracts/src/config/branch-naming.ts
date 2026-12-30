import { z } from 'zod'
import { BranchName, type FeatureName, type TicketId } from '#contracts/ids.ts'

export type BranchTemplates = { feature: string; ticket: string }

export const DEFAULT_BRANCH_TEMPLATES: BranchTemplates = {
  feature: 'feat/{feature}-{slug}',
  ticket: 'ticket/{feature}-{ticket}',
}

export const BranchTemplatesSchema = z
  .strictObject({
    feature: z.string().min(1).default(DEFAULT_BRANCH_TEMPLATES.feature),
    ticket: z.string().min(1).default(DEFAULT_BRANCH_TEMPLATES.ticket),
  })
  .prefault({})

const SLUG = '{slug}'
const TICKET = '{ticket}'

export const templateShown = (template: string) => template.replaceAll(/\{(\w+)\}/g, '<$1>')

const withFeature = (template: string, feature: string) => template.replace('{feature}', () => feature)

const NUMBER = /^\d+$/

export const branchNamingOf = (templates: BranchTemplates) => {
  const featureBranchPrefix = (feature: FeatureName) => withFeature(templates.feature, feature).slice(0, -SLUG.length)
  const ticketBranchPrefix = (feature: FeatureName) => withFeature(templates.ticket, feature).slice(0, -TICKET.length)
  const branchSlug = (feature: FeatureName, branch: string): string | undefined => {
    const prefix = featureBranchPrefix(feature)
    return branch.startsWith(prefix) && branch.length > prefix.length ? branch.slice(prefix.length) : undefined
  }
  return {
    /** The branch a feature's upstream documents are committed on, and its tickets start from (IDR branches-and-pull-requests). */
    featureBranch: (feature: FeatureName, slug?: string) =>
      BranchName.parse(
        slug === undefined
          ? withFeature(templates.feature.slice(0, -SLUG.length).replace(/[-._/]+$/, ''), feature)
          : `${featureBranchPrefix(feature)}${slug}`,
      ),
    featureBranchPrefix,
    featureBranchGlob: (feature: FeatureName) => `${featureBranchPrefix(feature)}*`,
    /** The slug a branch's name carries for the feature, the inverse of `featureBranch`: undefined while unnamed. */
    branchSlug,
    /** Whether a branch the glob matches is the feature's: `feat/nightly-2` is the unnamed branch of `nightly-2`, not of `nightly`. */
    isNamedFeatureBranch: (feature: FeatureName, branch: string): boolean => {
      const slug = branchSlug(feature, branch)
      return slug !== undefined && !NUMBER.test(slug)
    },
    /** The branch a ticket's work is committed on. */
    ticketBranch: (feature: FeatureName, ticket: TicketId) =>
      BranchName.parse(`${ticketBranchPrefix(feature)}${ticket}`),
    ticketBranchPrefix,
  }
}

export type BranchNaming = ReturnType<typeof branchNamingOf>

export const DEFAULT_BRANCH_NAMING: BranchNaming = branchNamingOf(DEFAULT_BRANCH_TEMPLATES)
