import type { BranchName, FeatureName } from '@bernard/contracts/ids'
import type { GitWork } from '#cli/runners/git/git.ts'
import { onAFeatureOrTicketBranch, PUSH_FORCE_IF_UPSTREAM } from '#cli/runners/push-scripts.ts'
import type { TicketOwner } from '#cli/runners/runner.ts'
import { quote } from '#cli/runners/shell.ts'
import { askRemoteIfAny, baseRef, fetchBase } from './branch-scripts.ts'

/** The slug of the branch the feature's working copy is on, once a step named it. */
export const currentSlug = ({ turns, context: { naming } }: GitWork, feature: FeatureName) =>
  turns
    .git({ feature }, { kind: 'other', script: 'git branch --show-current' })
    .then((branch) => naming.branchSlug(feature, branch.trim()))

export async function discardTicket(
  { place, turns, context: { naming } }: GitWork,
  { owner: { feature, ticket }, baseBranch }: { owner: TicketOwner; baseBranch: BranchName },
) {
  await turns.inTurn({ owner: { feature, ticket }, kind: 'release' }, () => {
    place.slots.free({ feature, ticket })
    return place.discard(feature, ticket)
  })
  // A Coder workspace is created on the remote branch when there is one: a leftover would bring its code back.
  // Reset rather than deleted, so that the pull request open on it stays.
  const branch = naming.ticketBranch(feature, ticket)
  await turns.git(
    { feature, baseBranch },
    {
      kind: 'release',
      script: [
        askRemoteIfAny(branch),
        'if [ "$rc" -ne 0 ]; then exit 0; fi',
        ...fetchBase(place.ticketBranches, baseBranch),
        baseRef(place.ticketBranches, baseBranch),
        `git push -q --force origin "$base:refs/heads/"${quote(branch)}`,
      ].join('\n'),
    },
  )
}

export async function restartFeature(
  { place, turns, context: { naming } }: GitWork,
  { feature, baseBranch }: { feature: FeatureName; baseBranch: BranchName },
) {
  // The branch keeps its name, for the pull requests that target it (ADR-0029), but none of its content.
  await turns.git(
    { feature, baseBranch },
    {
      kind: 'other',
      script: [
        ...fetchBase(place.ticketBranches, baseBranch),
        onAFeatureOrTicketBranch(naming, feature),
        baseRef(place.ticketBranches, baseBranch),
        'git reset -q --hard "$base"',
        'git clean -q -fd',
        `git clean -q -fdx -- ':(glob)**/.pipeline/**'`,
        PUSH_FORCE_IF_UPSTREAM,
      ].join('\n'),
    },
  )
}

export async function releaseTicket(
  { place, turns, context: { naming } }: GitWork,
  { owner: { feature, ticket }, landed }: { owner: TicketOwner; landed: boolean },
) {
  await turns.inTurn({ owner: { feature, ticket }, kind: 'release' }, () => {
    place.slots.free({ feature, ticket })
    return place.release({ feature, ticket }, { landed })
  })
  if (!landed) {
    return
  }
  const branch = naming.ticketBranch(feature, ticket)
  await turns.git(
    { feature },
    {
      kind: 'release',
      script: [
        askRemoteIfAny(branch),
        `if [ "$rc" -eq 0 ]; then git push -q origin --delete ${quote(branch)}; fi`,
      ].join('\n'),
    },
  )
}
