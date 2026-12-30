import type { TicketId } from '@bernard/contracts/ids'
import { endingOf } from '@bernard/contracts/pipeline/ending'
import { downstreamGraph, type Pipeline, ticketGraph } from '@bernard/contracts/pipeline/pipeline'
import { messageOf } from '#orchestrator/error-message.ts'
import type { StepOutcome, StepRequest } from '#orchestrator/step/step.ts'

export interface TicketRef {
  id: TicketId
  title?: string | undefined
  dependsOn: TicketId[]
  /** The graph the ticket goes through. Required when the pipeline declares several (IDR pipeline-graph). */
  graph?: string | undefined
  /** The key of the tracker issue the ticket follows. */
  trackerKey?: string | undefined
}

/** A ticket whose graph is resolved. */
export type DeliveredTicket = TicketRef & { graph: string }

/**
 * Keeps the delivery schedulable: unique ids, and dependencies that exist. An empty list is refused, unless the
 * downstream ends on `report`: such a feature hands over no code of its own, so one with nothing to do is done.
 */
export function validTickets(pipeline: Pipeline, tickets: TicketRef[] | undefined): DeliveredTicket[] {
  if (tickets === undefined || (tickets.length === 0 && endingOf(downstreamGraph(pipeline)) !== 'report')) {
    throw new Error('the tickets step passed without returning any ticket')
  }
  const ids = new Set(tickets.map((t) => t.id))
  if (ids.size !== tickets.length) {
    throw new Error('the tickets step returned duplicate ticket ids')
  }
  for (const t of tickets) {
    const unknown = t.dependsOn.filter((dep) => !ids.has(dep))
    if (unknown.length > 0) {
      throw new Error(`ticket ${t.id} depends on unknown tickets: ${unknown.join(', ')}`)
    }
  }
  const cycle = dependencyCycle(tickets)
  if (cycle !== undefined) {
    if (cycle.length === 2) {
      throw new Error(`ticket ${cycle[0]} depends on itself`)
    }
    throw new Error(`the tickets depend on each other in a cycle: ${cycle.join(' -> ')}`)
  }
  return tickets.map((t) => ({ ...t, graph: ticketGraph(pipeline.delivery, t) }))
}

function dependencyCycle(tickets: TicketRef[]): TicketId[] | undefined {
  const dependsOn = new Map(tickets.map((t) => [t.id, t.dependsOn]))
  const done = new Set<TicketId>()
  const path: TicketId[] = []
  const visit = (id: TicketId): TicketId[] | undefined => {
    const start = path.indexOf(id)
    if (start !== -1) {
      return [...path.slice(start), id]
    }
    if (done.has(id)) {
      return undefined
    }
    path.push(id)
    for (const dep of dependsOn.get(id) ?? []) {
      const cycle = visit(dep)
      if (cycle !== undefined) {
        return cycle
      }
    }
    path.pop()
    done.add(id)
    return undefined
  }
  for (const t of tickets) {
    const cycle = visit(t.id)
    if (cycle !== undefined) {
      return cycle
    }
  }
  return undefined
}

export const INVALID_TICKETS = 'invalid-tickets'

/**
 * A passed `tickets` step whose tickets the delivery cannot schedule fails with the reason as feedback: no ticket
 * while the downstream hands code over, duplicate ids, unknown dependencies, a cycle, or a graph the pipeline does not declare, or none while it declares
 * several. The feature's machine reruns it, instead of a crash its retry would not learn from.
 */
export function withTickets(
  pipeline: Pipeline,
  { request, outcome }: { request: StepRequest; outcome: StepOutcome },
): StepOutcome {
  if (request.ref.step === 'tickets' && outcome.result === 'passed') {
    try {
      validTickets(pipeline, outcome.tickets)
    } catch (error) {
      return {
        ...outcome,
        result: 'failed',
        failureClass: INVALID_TICKETS,
        error: messageOf(error),
      }
    }
  }
  return outcome
}
