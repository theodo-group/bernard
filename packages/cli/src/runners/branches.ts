import type { ActorRef, TicketActorRef } from '@bernard/contracts/actor-ref'
import type { BranchName } from '@bernard/contracts/ids'
import { askRemoteIfAny, baseRef, fetchBase } from './branch-scripts.ts'
import type { GitWork } from './git/git.ts'
import { onAFeatureOrTicketBranch, PUSH_FORCE_IF_UPSTREAM } from './push-scripts.ts'
import { quote } from './shell.ts'

/** The slug of the branch the feature's working copy is on, once a step named it. */
export const currentSlug = ({ turns, context: { naming } }: GitWork, ref: ActorRef) =>
  turns
    .git({ ref }, { kind: 'other', script: 'git branch --show-current' })
    .then((branch) => naming.branchSlug(ref.feature, branch.trim()))

export async function discardTicket(
  { place, turns, context: { naming } }: GitWork,
  { ref, baseBranch }: { ref: TicketActorRef; baseBranch: BranchName },
) {
  await turns.inTurn({ ref, kind: 'release' }, () => place.discard(ref))
  // A Coder workspace is created on the remote branch when there is one: a leftover would bring its code back.
  // Reset rather than deleted, so that the pull request open on it stays.
  const branch = naming.ticketBranch(ref.feature, ref.ticket)
  await turns.git(
    { ref: ref.featureRef, baseBranch },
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
  { ref, baseBranch }: { ref: ActorRef; baseBranch: BranchName },
) {
  // The branch keeps its name, for the pull requests that target it (ADR-0029), but none of its content.
  await turns.git(
    { ref, baseBranch },
    {
      kind: 'other',
      script: [
        ...fetchBase(place.ticketBranches, baseBranch),
        onAFeatureOrTicketBranch(naming, ref.feature),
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
  { ref, landed }: { ref: TicketActorRef; landed: boolean },
) {
  await turns.inTurn({ ref, kind: 'release' }, () => place.release(ref, { landed }))
  if (!landed) {
    return
  }
  const branch = naming.ticketBranch(ref.feature, ref.ticket)
  await turns.git(
    { ref: ref.featureRef },
    {
      kind: 'release',
      script: [
        askRemoteIfAny(branch),
        `if [ "$rc" -eq 0 ]; then git push -q origin --delete ${quote(branch)}; fi`,
      ].join('\n'),
    },
  )
}
