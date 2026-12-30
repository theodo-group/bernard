import { ActorId } from '#contracts/actor-id.ts'
import { StepId, type TicketId } from '#contracts/ids.ts'

type StoredAttempt = { step: string; attempt: number }

export class AttemptRef {
  readonly actorId: ActorId
  readonly step: StepId
  readonly attempt: number

  constructor(actorId: ActorId, { step, attempt }: { step: StepId; attempt: number }) {
    this.actorId = actorId
    this.step = step
    this.attempt = attempt
  }

  /** The name of an attempt's folder in its record: `<step>-<attempt>`. */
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
    return AttemptRef.keyOf({ ticket: this.actorId.ticket, step: this.step, attempt: this.attempt })
  }
}
