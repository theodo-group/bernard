import type { ActorId } from '@bernard/contracts/actor-id'
import type { BranchName } from '@bernard/contracts/ids'
import { perTicketBaseBranch } from '#orchestrator/feature/branch.ts'
import type { StepContext } from './step.ts'

export interface Checkout {
  actorId: ActorId
  branch: BranchName
  baseBranch: BranchName
}

/**
 * A ticket starts from the branch of the ticket it stacks on, or from its feature's branch, or from the pipeline's base
 * branch under `per-ticket` (IDR branches-and-pull-requests): a ticket that ends on merge never stacks (ADR-0041), so its base branch is its
 * merge target.
 */
export function checkoutOf({
  actorId,
  stackOn,
  slug,
  pipeline,
  naming,
}: Pick<StepContext, 'actorId' | 'stackOn' | 'slug' | 'pipeline' | 'naming'>): Checkout {
  const { feature, ticket } = actorId
  const featureBranch = naming.featureBranch(feature, slug)
  if (ticket === undefined) {
    return { actorId, branch: featureBranch, baseBranch: pipeline.baseBranch }
  }
  return {
    actorId,
    branch: naming.ticketBranch(feature, ticket),
    baseBranch:
      stackOn !== undefined ? naming.ticketBranch(feature, stackOn) : (perTicketBaseBranch(pipeline) ?? featureBranch),
  }
}
