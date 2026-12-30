import type { FeatureName, TicketId } from '@bernard/contracts/ids'

const FEATURE_SUFFIX = 'plan'

// A ticket whose last word is `plan` or `x` gets `-x` after it: no ticket workspace ends in `-plan`, and two tickets never share a name.
const ESCAPED = /(^|-)(plan|x)$/

/** Coder names: letters, digits and single hyphens, at most 32 characters. */
export function workspaceName(feature: FeatureName, ticket?: TicketId): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const ticketSlug = ticket === undefined ? undefined : slug(ticket)
  const suffix = ticketSlug === undefined ? FEATURE_SUFFIX : ESCAPED.test(ticketSlug) ? `${ticketSlug}-x` : ticketSlug
  return `${slug(feature)
    .slice(0, 31 - suffix.length)
    .replace(/-$/, '')}-${suffix}`
}

export const isFeatureWorkspace = (name: string) => name.endsWith(`-${FEATURE_SUFFIX}`)
