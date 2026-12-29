import type { TicketId } from '@bernard/contracts/ids'
import { ticketLands, ticketReportStep } from '@bernard/contracts/pipeline/pipeline'
import type { DependencyReport } from '#orchestrator/step/step.ts'
import type { DeliveredTicket } from '#orchestrator/ticket/ticket-ref.ts'
import type { FeatureContext } from './feature.ts'

export type DeliveryContext = Pick<FeatureContext, 'pipeline' | 'tickets' | 'started' | 'done' | 'landed'>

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

  reports(ticket: DeliveredTicket): DependencyReport[] {
    return ticket.dependsOn.flatMap((dep) => {
      const dependency = this.#context.tickets.find((t) => t.id === dep)
      const step = dependency === undefined ? undefined : ticketReportStep(this.#context.pipeline.delivery, dependency)
      return step === undefined ? [] : [{ ticket: dep, step }]
    })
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
}
