import { ActorId } from './actor-id.ts'
import { StepId, type TicketId } from './ids.ts'

type StoredAttempt = { step: string; attempt: number }

/**
 * The identity of an attempt: the actor it ran for, its step and its number. The names the factory builds from it, of
 * its folder, in a message or as a key in memory, are built here.
 */
export class AttemptRef {
  readonly actorId: ActorId
  readonly step: StepId
  readonly attempt: number

  constructor(actorId: ActorId, { step, attempt }: { step: StepId; attempt: number }) {
    this.actorId = actorId
    this.step = step
    this.attempt = attempt
  }

  static folderOf({ step, attempt }: StoredAttempt): string {
    return `${step}-${attempt}`
  }

  static parseFolder(folder: string): { step: StepId; attempt: number } | undefined {
    const [, name, attempt] = /^(.+)-(\d+)$/.exec(folder) ?? []
    const step = StepId.safeParse(name)
    return step.success ? { step: step.data, attempt: Number(attempt) } : undefined
  }

  static labelOf({ step, attempt }: StoredAttempt): string {
    return `${step} #${attempt}`
  }

  static keyOf({ ticket, ...stored }: StoredAttempt & { ticket?: TicketId | undefined }): string {
    return `${ActorId.nameOf(ticket)} ${AttemptRef.labelOf(stored)}`
  }

  get folder(): string {
    return AttemptRef.folderOf(this)
  }

  get label(): string {
    return AttemptRef.labelOf(this)
  }

  get key(): string {
    return `${this.actorId.name} ${this.label}`
  }
}
