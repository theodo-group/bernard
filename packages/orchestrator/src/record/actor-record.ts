import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { AppendRecord } from '#orchestrator/ports.ts'
import type { Decision } from '#orchestrator/status/answer.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import { RecordDivergence } from './divergence.ts'
import { describeLine, type RecordLine } from './layout.ts'
import { type AttemptLine, interruptedByBlockOrFresh, lineFor, waitsForEvent } from './lines.ts'

export class ActorRecord {
  readonly #id: ActorId
  readonly #write: AppendRecord
  readonly #lines: RecordLine[]
  // The lines the record has left to replay. A decision is replayed by the machine itself, so it is not
  // queued: only its count is kept, so that it is not recorded twice.
  readonly #left: RecordLine[]
  #decisionsLogged: number
  #waiting: (() => void)[] = []
  // One record's lines are committed one at a time, in order.
  #written = Promise.resolve()

  constructor(id: ActorId, { lines, write }: { lines: RecordLine[]; write: AppendRecord }) {
    this.#id = id
    this.#write = write
    this.#lines = lines
    this.#left = lines.filter((line) => line.kind !== 'start' && line.kind !== 'decision')
    this.#decisionsLogged = lines.filter((line) => line.kind === 'decision').length
  }

  get replaying(): boolean {
    return this.#left.length > 0
  }

  get linesToReplay(): number {
    return this.#left.length
  }

  get next(): RecordLine | undefined {
    return this.#left[0]
  }

  landsLater(ticket: string): boolean {
    return this.#left.some((line) => line.kind === 'landed' && line.ticket === ticket)
  }

  lineOf(request: StepRequest, kinds: AttemptLine['kind'][]): RecordLine | undefined {
    return lineFor(this.#left, { request, kinds })
  }

  holdsBack(request: StepRequest, kinds: AttemptLine['kind'][]): boolean {
    return waitsForEvent(this.#left, { request, kinds })
  }

  // A block or a fresh start interrupted the step: it has no result, and the machine takes that event next.
  interrupts(request: StepRequest): boolean {
    return interruptedByBlockOrFresh(this.#left, request)
  }

  take(line: RecordLine): void {
    const index = this.#left.indexOf(line)
    if (index === -1) {
      throw new Error(`the record of ${this.#id.name} has no such line left to replay: ${describeLine(line)}`)
    }
    this.#left.splice(index, 1)
    if (line.kind !== 'event' && line.kind !== 'landed') {
      return
    }
    const waiting = this.#waiting
    this.#waiting = []
    for (const resume of waiting) {
      resume()
    }
  }

  eventTaken(): Promise<void> {
    return new Promise((resolve) => {
      this.#waiting.push(resolve)
    })
  }

  append(line: RecordLine): Promise<void> {
    this.#written = this.#written.then(() => this.#write(this.#id, line))
    return this.#written
  }

  appendDecisions(decisions: Decision[]): void {
    for (const decision of decisions.slice(this.#decisionsLogged)) {
      void this.append({ kind: 'decision', decision })
    }
    this.#decisionsLogged = Math.max(this.#decisionsLogged, decisions.length)
  }

  written(): Promise<void> {
    return this.#written
  }

  divergedFromStep(ref: AttemptRef, next: RecordLine): RecordDivergence {
    const holds = this.#divergence(next, `runs ${ref.label}`)
    const replayed = next.kind === 'result' || next.kind === 'crash' ? this.#replayedResult(next) : undefined
    if (replayed === undefined) {
      return new RecordDivergence(holds, { record: this.#id.name, line: this.#numberOf(next), remove: false })
    }
    const line = this.#numberOf(replayed)
    return new RecordDivergence(
      `${holds}, and its line ${line} already holds the result of ${AttemptRef.labelOf(replayed)}: a resume that had not read line ${line} ran the step again`,
      { record: this.#id.name, line, remove: true },
    )
  }

  divergedFromScope(ref: AttemptRef, next: RecordLine): RecordDivergence {
    return new RecordDivergence(this.#divergence(next, `checks the write scope of ${ref.label}`), {
      record: this.#id.name,
      line: this.#numberOf(next),
      remove: false,
    })
  }

  #divergence(next: RecordLine, machine: string): string {
    return `the record of ${this.#id.name} diverges from the pipeline: its line ${this.#numberOf(next)} holds ${describeLine(next)} where the machine ${machine}`
  }

  #numberOf(line: RecordLine): number {
    return this.#lines.indexOf(line) + 1
  }

  #replayedResult({ step, attempt }: AttemptLine) {
    return this.#lines
      .filter((line) => line.kind === 'result')
      .find((line) => line.step === step && line.attempt === attempt && !this.#left.includes(line))
  }
}
