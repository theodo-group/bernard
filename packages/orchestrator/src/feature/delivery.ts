import type { TicketId } from '@bernard/contracts/ids'
import { ticketLands } from '@bernard/contracts/pipeline/pipeline'
import type { DeliveredTicket } from '#orchestrator/ticket/ticket-ref.ts'
import type { FeatureContext } from './feature.ts'

export type DeliveryContext = Pick<FeatureContext, 'pipeline' | 'tickets' | 'started' | 'done' | 'merged' | 'landed'>

export class Delivery {
  readonly #context: DeliveryContext

  constructor(context: DeliveryContext) {
    this.#context = context
  }

  has(id: TicketId): boolean {
    return this.#context.tickets.some((t) => t.id === id)
  }

  isStarted(id: TicketId): boolean {
    return this.#context.started.includes(id)
  }

  isDone(id: TicketId): boolean {
    return this.#context.done.includes(id)
  }

  // A ticket whose graph ends on `merge` is delivered once its commits are on the feature's branch: a dependent cut
  // from the branch before that would lack them (ADR-0041).
  isDelivered(id: TicketId): boolean {
    const ticket = this.#context.tickets.find((t) => t.id === id)
    return this.isDone(id) && (ticket === undefined || !this.#lands(ticket) || this.#context.landed.includes(id))
  }

  allDelivered(): boolean {
    return this.#context.tickets.every((t) => this.isDelivered(t.id))
  }

  waitingFor(ticket: DeliveredTicket): TicketId[] {
    return ticket.dependsOn.filter((dep) => !this.isDelivered(dep))
  }

  ready(): DeliveredTicket[] {
    return this.#context.tickets.filter((t) => !this.isStarted(t.id) && this.waitingFor(t).length === 0)
  }

  startable(): DeliveredTicket[] {
    return this.ready().filter((t) => !this.#stackedTooMuch(t))
  }

  stuck(): DeliveredTicket[] {
    return this.ready().filter((t) => this.#stackedTooMuch(t))
  }

  stuckReason(ticket: DeliveredTicket): string {
    const unmerged = this.#unmerged(ticket).join(', ')
    return this.#lands(ticket)
      ? `ticket ${ticket.id} ends on merge, so it cannot depend on ${unmerged}, done but not merged`
      : `ticket ${ticket.id} depends on ${unmerged}, done but not merged: a ticket can stack on one unmerged ticket only`
  }

  stackOn(ticket: DeliveredTicket): TicketId | undefined {
    return this.#unmerged(ticket)[0]
  }

  dependents(id: TicketId): TicketId[] {
    const found = new Set<TicketId>()
    const visit = (of: TicketId) => {
      for (const other of this.#context.tickets.filter((t) => t.dependsOn.includes(of))) {
        if (!found.has(other.id)) {
          found.add(other.id)
          visit(other.id)
        }
      }
    }
    visit(id)
    return [...found]
  }

  startedDependents(id: TicketId): TicketId[] {
    return this.dependents(id).filter((dependent) => this.isStarted(dependent))
  }

  #lands(ticket: DeliveredTicket): boolean {
    return ticketLands(this.#context.pipeline.delivery, ticket)
  }

  #unmerged(ticket: DeliveredTicket): TicketId[] {
    return ticket.dependsOn.filter((dep) => !this.#context.merged.includes(dep))
  }

  // A ticket stacks on one unmerged ticket at most, and one that lands on none: it would carry the
  // unreviewed commits of the ticket into the feature's branch (ADR-0041).
  #stackedTooMuch(ticket: DeliveredTicket): boolean {
    return this.#unmerged(ticket).length > (this.#lands(ticket) ? 0 : 1)
  }
}
