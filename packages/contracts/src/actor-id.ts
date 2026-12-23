import { type FeatureName, TicketId } from './ids.ts'

const FEATURE = 'feature'
const TICKET_ACTOR_PREFIX = 'ticket-'

/**
 * The identity of an actor: the feature, or one of its tickets, whose record, attempts and messages it names.
 * Each name the factory writes for it, in a path, a machine's id, a key or a message, is built here.
 */
export class ActorId {
  readonly feature: FeatureName
  readonly ticket?: TicketId

  constructor(feature: FeatureName) {
    this.feature = feature
  }

  static of(feature: FeatureName, ticket: TicketId | undefined): ActorId {
    return ticket === undefined ? new ActorId(feature) : ActorId.forTicket(feature, ticket)
  }

  static forTicket(feature: FeatureName, ticket: TicketId): TicketActorId {
    return new TicketActorId(feature, ticket)
  }

  /** The feature or the ticket whose machine runs under `machineId`, or undefined for an actor that runs a step. */
  static ofMachine(machineId: string, feature: FeatureName): ActorId | undefined {
    if (machineId === FEATURE) {
      return new ActorId(feature)
    }
    const ticket = TicketId.safeParse(ActorId.ticketOfMachine(machineId))
    return ticket.success ? ActorId.forTicket(feature, ticket.data) : undefined
  }

  // Warning: unchecked, the suffix is any string, as the readers of past traces have always read a machine's id.
  static ticketOfMachine(machineId: string): string | undefined {
    return machineId.startsWith(TICKET_ACTOR_PREFIX) ? machineId.slice(TICKET_ACTOR_PREFIX.length) : undefined
  }

  static nameOf(ticket: TicketId | undefined): string {
    return ticket ?? FEATURE
  }

  static labelOf(ticket: string | undefined): string {
    return ticket === undefined ? `the ${FEATURE}` : `ticket ${ticket}`
  }

  static machineIdOf(ticket: string | undefined): string {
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
    return `${ActorId.nameOf(ticket)} ${step} #${attempt}`
  }

  get featureActorId(): ActorId {
    return new ActorId(this.feature)
  }

  get name(): string {
    return ActorId.nameOf(this.ticket)
  }

  get label(): string {
    return ActorId.labelOf(this.ticket)
  }

  get machineId(): string {
    return ActorId.machineIdOf(this.ticket)
  }

  get workingCopyKey(): string {
    return `${this.feature}/${this.ticket ?? ''}`
  }

  attemptKey(step: string, attempt: number): string {
    return ActorId.attemptKeyOf({ ticket: this.ticket, step, attempt })
  }

  traceKey(step: string, attempt: number): string {
    return `${this.ticket ?? ''}/${step}/${attempt}`
  }
}

export class TicketActorId extends ActorId {
  override readonly ticket: TicketId

  constructor(feature: FeatureName, ticket: TicketId) {
    super(feature)
    this.ticket = ticket
  }
}
