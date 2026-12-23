import { ActorRef, type TicketActorRef } from '@bernard/contracts/actor-ref'
import type { BranchName } from '@bernard/contracts/ids'
import { Delivery } from './delivery.ts'
import type { FeatureContext } from './feature.ts'

export interface FreshReset {
  ref: TicketActorRef
  baseBranch: BranchName
}

export type FreshStart = { refused: string } | { resets: FreshReset[] }

export function freshStartOf(
  context: FeatureContext,
  { ref, baseBranchOf }: { ref: TicketActorRef; baseBranchOf: (ref: TicketActorRef) => BranchName | undefined },
): FreshStart {
  const { feature, ticket } = ref
  const delivery = new Delivery(context)
  if (!delivery.has(ticket)) {
    return { refused: `the record of feature ${feature} holds no ticket ${ticket}` }
  }
  if (delivery.isDone(ticket)) {
    return { refused: `ticket ${ticket} is DONE: a done ticket cannot start afresh` }
  }
  if (!delivery.isStarted(ticket)) {
    return { refused: `ticket ${ticket} has not started: nothing to start afresh` }
  }
  const dependents = delivery.startedDependents(ticket)
  const done = dependents.filter((id) => delivery.isDone(id))
  if (done.length > 0) {
    return { refused: `ticket ${done.join(', ')} depends on ${ticket} and is DONE: a done ticket cannot start afresh` }
  }
  const resets = [ticket, ...dependents].flatMap((id) => {
    const reset = ActorRef.forTicket(feature, id)
    const baseBranch = baseBranchOf(reset)
    return baseBranch === undefined ? [] : [{ ref: reset, baseBranch } satisfies FreshReset]
  })
  return { resets }
}
