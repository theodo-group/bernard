import type { BranchNaming } from '@bernard/contracts/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import { quote } from './shell.ts'

/** How many times a landing tries again when the feature's branch moved between its merge and its push. */
export const LAND_ROUNDS = 5

/** What git's refusal of a push says when the branch moved since the merge, a lock race on its ref included: the one refusal a landing tries again. */
const MOVED_PATTERNS = ['non-fast-forward', 'fetch first', 'cannot lock ref', 'failed to update ref']

/** How many times a fetch is tried when another worktree's fetch updates the same refs. */
export const FETCH_TRIES = 5

export const isLostRefLock = (stderr: string) => stderr.includes('cannot lock ref')

export const isMovedBase = (stderr: string) => MOVED_PATTERNS.some((pattern) => stderr.includes(pattern))

export const PUSH = 'git push -q -u origin HEAD'
const HAS_UPSTREAM = `git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1`
export const PUSH_FORCE_IF_UPSTREAM = `if ${HAS_UPSTREAM}; then git push -q --force-with-lease; fi`

/**
 * Refuses to push from any branch but a feature's or a ticket's, such as a base branch a session may have
 * checked out (ADR-0029).
 */
export const onAFeatureOrTicketBranch = (naming: BranchNaming, feature: FeatureName) =>
  `case "$(git branch --show-current)" in ${quote(naming.featureBranch(feature))}|${quote(naming.featureBranchPrefix(feature))}*|${quote(naming.ticketBranchPrefix(feature))}*) ;; *) echo 'only the feature branch or one of its tickets is pushed from this working copy' >&2; exit 1 ;; esac`

/** Names the feature's branch with the slug a passed step returned, unless it is named already (ADR-0029). */
export function nameFeatureBranch(
  naming: BranchNaming,
  { feature, slug }: { feature: FeatureName; slug: string | undefined },
): string[] {
  if (slug === undefined) {
    return []
  }
  const unnamed = quote(naming.featureBranch(feature))
  const named = quote(naming.featureBranch(feature, slug))
  return [`if [ "$(git branch --show-current)" = ${unnamed} ]; then git branch -m ${named}; fi`]
}
