import { type FeatureName, TicketId } from './ids.ts'

const FEATURE = 'feature'
const TICKET_ACTOR_PREFIX = 'ticket-'

/**
 * The plain name of an actor: the feature, or one of its tickets, whose record, attempts and messages it names.
 * Each name the factory writes for it, in a path, an actor's id, a key or a message, is built here.
 */
export class ActorRef {
  readonly feature: FeatureName
  readonly ticket?: TicketId

  constructor(feature: FeatureName, ticket?: TicketId) {
    this.feature = feature
    if (ticket !== undefined) {
      this.ticket = ticket
    }
  }

  static of({ feature, ticket }: { feature: FeatureName; ticket?: TicketId | undefined }): ActorRef {
    return new ActorRef(feature, ticket)
  }

  static forTicket(feature: FeatureName, ticket: TicketId): TicketActorRef {
    return Object.assign(new ActorRef(feature), { ticket })
  }

  /** The feature or the ticket whose machine runs under `actorId`, or undefined for an actor that runs a step. */
  static ofActor(actorId: string, feature: FeatureName): ActorRef | undefined {
    if (actorId === FEATURE) {
      return new ActorRef(feature)
    }
    const ticket = TicketId.safeParse(ActorRef.ticketOfActor(actorId))
    return ticket.success ? ActorRef.forTicket(feature, ticket.data) : undefined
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
    return `${ActorRef.nameOf(ticket)} ${step} #${attempt}`
  }

  /** The ref of the feature itself: a ticket's gives its feature's. */
  get featureRef(): ActorRef {
    return new ActorRef(this.feature)
  }

  get name(): string {
    return ActorRef.nameOf(this.ticket)
  }

  get label(): string {
    return ActorRef.labelOf(this.ticket)
  }

  get actorId(): string {
    return ActorRef.actorIdOf(this.ticket)
  }

  get workingCopyKey(): string {
    return `${this.feature}/${this.ticket ?? ''}`
  }

  attemptKey(step: string, attempt: number): string {
    return ActorRef.attemptKeyOf({ ticket: this.ticket, step, attempt })
  }

  traceKey(step: string, attempt: number): string {
    return `${this.ticket ?? ''}/${step}/${attempt}`
  }
}

export type TicketActorRef = ActorRef & { readonly ticket: TicketId }
