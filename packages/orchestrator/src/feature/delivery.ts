import type { TicketId } from '@bernard/contracts/ids'
import { type Pipeline, ticketLands } from '@bernard/contracts/pipeline/pipeline'
import type { ActorView } from '#orchestrator/status/standing.ts'
import type { DeliveredTicket } from '#orchestrator/ticket/ticket-ref.ts'

export interface DeliveryState {
  tickets: DeliveredTicket[]
  started: TicketId[]
  done: TicketId[]
  merged: TicketId[]
  /** The tickets whose graph ends on `merge` whose landing on their merge target is done. */
  landed: TicketId[]
  /** Set while a human blocks the feature's delivery: no ticket starts, and a retry revives `tickets`, those it parked. */
  held?: { reason: string; tickets: TicketId[] } | undefined
}

export type DeliveryContext = DeliveryState & { pipeline: Pipeline }

export type TicketView = ActorView & { ticket: TicketId; trackerKey?: string }

export class Delivery {
  readonly #context: DeliveryContext

  constructor(context: DeliveryContext) {
    this.#context = context
  }

  get tickets(): readonly DeliveredTicket[] {
    return this.#context.tickets
  }

  get done(): readonly TicketId[] {
    return this.#context.done
  }

  has(id: TicketId): boolean {
    return this.#ticketOf(id) !== undefined
  }

  isStarted(id: TicketId): boolean {
    return this.#context.started.includes(id)
  }

  isDone(id: TicketId): boolean {
    return this.#context.done.includes(id)
  }

  hasLanded(id: TicketId): boolean {
    return this.#context.landed.includes(id)
  }

  get isHeld(): boolean {
    return this.#context.held !== undefined
  }

  parked(): TicketId[] {
    return this.#context.held?.tickets ?? []
  }

  running(): TicketId[] {
    return this.#context.started.filter((id) => !this.isDone(id))
  }

  lands(id: TicketId): boolean {
    const ticket = this.#ticketOf(id)
    return ticket !== undefined && this.#lands(ticket)
  }

  // A ticket whose graph ends on `merge` is delivered once its commits are on the feature's branch: a dependent cut
  // from the branch before that would lack them (ADR-0041).
  isDelivered(id: TicketId): boolean {
    return this.isDone(id) && (!this.lands(id) || this.hasLanded(id))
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

  ticketViews(standing: (id: TicketId) => ActorView | undefined): TicketView[] {
    return this.#context.tickets.map((ticket) => ({
      ticket: ticket.id,
      ...(ticket.trackerKey !== undefined && { trackerKey: ticket.trackerKey }),
      ...this.#viewOf(ticket, standing),
    }))
  }

  withStarted(tickets: TicketId[]): Pick<DeliveryState, 'started'> {
    return { started: [...this.#context.started, ...tickets] }
  }

  withDone({ ticket, merged }: { ticket: TicketId; merged: boolean }): Pick<DeliveryState, 'done' | 'merged'> {
    return {
      done: [...this.#context.done, ticket],
      merged: merged ? [...this.#context.merged, ticket] : this.#context.merged,
    }
  }

  withLanded(ticket: TicketId): Pick<DeliveryState, 'landed'> {
    return { landed: [...this.#context.landed, ticket] }
  }

  withHeld({ reason, tickets }: { reason: string; tickets: TicketId[] }): Pick<DeliveryState, 'held'> {
    return { held: { reason, tickets } }
  }

  withRelease(): Pick<DeliveryState, 'held'> {
    return { held: undefined }
  }

  #viewOf(ticket: DeliveredTicket, standing: (id: TicketId) => ActorView | undefined): ActorView {
    if (this.isDone(ticket.id)) {
      return { state: 'done' }
    }
    return standing(ticket.id) ?? { state: 'not started', after: this.waitingFor(ticket) }
  }

  #ticketOf(id: TicketId): DeliveredTicket | undefined {
    return this.#context.tickets.find((t) => t.id === id)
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
