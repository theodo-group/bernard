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
    const ticket = actorId.startsWith(TICKET_ACTOR_PREFIX)
      ? TicketId.safeParse(actorId.slice(TICKET_ACTOR_PREFIX.length))
      : undefined
    return new Owner(feature, ticket?.success ? ticket.data : undefined)
  }

  get name(): string {
    return this.ticket ?? FEATURE
  }

  get label(): string {
    return this.ticket === undefined ? `the ${FEATURE}` : `ticket ${this.ticket}`
  }

  get actorId(): string {
    return this.ticket === undefined ? FEATURE : `${TICKET_ACTOR_PREFIX}${this.ticket}`
  }

  get workingCopyKey(): string {
    return `${this.feature}/${this.ticket ?? ''}`
  }

  attemptKey(step: string, attempt: number): string {
    return `${this.name} ${step} #${attempt}`
  }

  traceKey(step: string, attempt: number): string {
    return `${this.ticket ?? ''}/${step}/${attempt}`
  }
}
