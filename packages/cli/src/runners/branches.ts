import type { ActorId, TicketActorId } from '@bernard/contracts/actor-id'
import type { BranchName } from '@bernard/contracts/ids'
import { askRemoteIfAny, baseRef, fetchBase } from './branch-scripts.ts'
import type { GitWork } from './git/git.ts'
import { onAFeatureOrTicketBranch, PUSH_FORCE_IF_UPSTREAM } from './push-scripts.ts'
import { quote } from './shell.ts'

/** The slug of the branch the feature's working copy is on, once a step named it. */
export const currentSlug = ({ turns, context: { naming } }: GitWork, actorId: ActorId) =>
  turns
    .git({ actorId }, { kind: 'other', script: 'git branch --show-current' })
    .then((branch) => naming.branchSlug(actorId.feature, branch.trim()))

export async function discardTicket(
  { place, turns, context: { naming } }: GitWork,
  { actorId, baseBranch }: { actorId: TicketActorId; baseBranch: BranchName },
) {
  await turns.inTurn({ actorId, kind: 'release' }, () => place.discard(actorId))
  // A Coder workspace is created on the remote branch when there is one: a leftover would bring its code back.
  // Reset rather than deleted, so that the pull request open on it stays.
  const branch = naming.ticketBranch(actorId.feature, actorId.ticket)
  await turns.git(
    { actorId: actorId.featureActorId, baseBranch },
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
  { actorId, baseBranch }: { actorId: ActorId; baseBranch: BranchName },
) {
  // The branch keeps its name, for the pull requests that target it (ADR-0029), but none of its content.
  await turns.git(
    { actorId, baseBranch },
    {
      kind: 'other',
      script: [
        ...fetchBase(place.ticketBranches, baseBranch),
        onAFeatureOrTicketBranch(naming, actorId.feature),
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
  { actorId, landed }: { actorId: TicketActorId; landed: boolean },
) {
  await turns.inTurn({ actorId, kind: 'release' }, () => place.release(actorId, { landed }))
  if (!landed) {
    return
  }
  const branch = naming.ticketBranch(actorId.feature, actorId.ticket)
  await turns.git(
    { actorId: actorId.featureActorId },
    {
      kind: 'release',
      script: [
        askRemoteIfAny(branch),
        `if [ "$rc" -eq 0 ]; then git push -q origin --delete ${quote(branch)}; fi`,
      ].join('\n'),
    },
  )
}
