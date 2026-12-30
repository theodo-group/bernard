import type { ActorId } from '@bernard/contracts/actor-id'
import type { StepRequest } from '@bernard/orchestrator/step/step'

/**
 * What picks a working copy and its branches: a step's request, or an actor's id. A request names the
 * branches. An id does not: a ticket's working copy is on the ticket's branch, and a feature's on its own.
 */
export type WorkingCopyRef = { actorId: ActorId } & Partial<Pick<StepRequest, 'branch' | 'baseBranch'>>

export function workingCopyOf({ ref, branch, baseBranch }: StepRequest): WorkingCopyRef {
  return {
    actorId: ref.actorId,
    branch,
    baseBranch,
  }
}
