import { type FeatureName, TicketId } from './ids.ts'

const FEATURE = 'feature'
const TICKET_ACTOR_PREFIX = 'ticket-'

/**
 * What a record, an attempt or a message belongs to: a feature, or one of its tickets.
 * Each name the factory writes for it, in a path, an actor's id, a key or a message, is built here.
 */
export class Owner {
  readonly feature: FeatureName
  readonly ticket?: TicketId

  constructor(feature: FeatureName, ticket?: TicketId) {
    this.feature = feature
    if (ticket !== undefined) {
      this.ticket = ticket
    }
  }

  static of({ feature, ticket }: { feature: FeatureName; ticket?: TicketId | undefined }): Owner {
    return new Owner(feature, ticket)
  }

  static ofActor(actorId: string, feature: FeatureName): Owner {
    const ticket = TicketId.safeParse(Owner.ticketOfActor(actorId))
    return new Owner(feature, ticket.success ? ticket.data : undefined)
  }

  // Warning: unchecked, the suffix is any string, as the readers of past traces have always read an actor's id.
  static ticketOfActor(actorId: string): string | undefined {
    return actorId.startsWith(TICKET_ACTOR_PREFIX) ? actorId.slice(TICKET_ACTOR_PREFIX.length) : undefined
  }

  static nameOf(ticket: TicketId | undefined): string {
    return ticket ?? FEATURE
  }

  static labelOf(ticket: string | undefined): string {
    return ticket === undefined ? `the ${FEATURE}` : `ticket ${ticket}`
  }

  static actorIdOf(ticket: string | undefined): string {
    return ticket === undefined ? FEATURE : `${TICKET_ACTOR_PREFIX}${ticket}`
  }

  static attemptKeyOf({
    ticket,
    step,
    attempt,
  }: {
    ticket?: TicketId | undefined
    step: string
    attempt: number
  }): string {
    return `${Owner.nameOf(ticket)} ${step} #${attempt}`
  }

  get name(): string {
    return Owner.nameOf(this.ticket)
  }

  get label(): string {
    return Owner.labelOf(this.ticket)
  }

  get actorId(): string {
    return Owner.actorIdOf(this.ticket)
  }

  get workingCopyKey(): string {
    return `${this.feature}/${this.ticket ?? ''}`
  }

  attemptKey(step: string, attempt: number): string {
    return Owner.attemptKeyOf({ ticket: this.ticket, step, attempt })
  }

  traceKey(step: string, attempt: number): string {
    return `${this.ticket ?? ''}/${step}/${attempt}`
  }
}
