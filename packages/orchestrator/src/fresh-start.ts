import type { BranchName, TicketId } from '@bernard/contracts/ids'
import type { FeatureContext } from './feature.ts'

export function startedDependents(context: FeatureContext, ticket: TicketId): TicketId[] {
  const found = new Set<TicketId>()
  const visit = (id: TicketId) => {
    for (const other of context.tickets.filter((t) => t.dependsOn.includes(id))) {
      if (!found.has(other.id)) {
        found.add(other.id)
        visit(other.id)
      }
    }
  }
  visit(ticket)
  return [...found].filter((id) => context.started.includes(id))
}

export interface FreshReset {
  ticket: TicketId
  baseBranch: BranchName
}

export type FreshStart = { refused: string } | { resets: FreshReset[] }

export function freshStartOf(
  context: FeatureContext,
  { ticket, baseBranchOf }: { ticket: TicketId; baseBranchOf: (ticket: TicketId) => BranchName | undefined },
): FreshStart {
  if (!context.tickets.some((t) => t.id === ticket)) {
    return { refused: `the record of feature ${context.feature} holds no ticket ${ticket}` }
  }
  if (context.done.includes(ticket)) {
    return { refused: `ticket ${ticket} is DONE: a done ticket cannot start afresh` }
  }
  if (!context.started.includes(ticket)) {
    return { refused: `ticket ${ticket} has not started: nothing to start afresh` }
  }
  const dependents = startedDependents(context, ticket)
  const done = dependents.filter((id) => context.done.includes(id))
  if (done.length > 0) {
    return { refused: `ticket ${done.join(', ')} depends on ${ticket} and is DONE: a done ticket cannot start afresh` }
  }
  const resets = [ticket, ...dependents].flatMap((id) => {
    const baseBranch = baseBranchOf(id)
    return baseBranch === undefined ? [] : [{ ticket: id, baseBranch } satisfies FreshReset]
  })
  return { resets }
}
