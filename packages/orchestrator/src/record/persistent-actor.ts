import type { ActorId } from '@bernard/contracts/actor-id'
import type { StepId } from '@bernard/contracts/ids'
import type { AppendRecord } from '#orchestrator/ports.ts'
import type { Decision } from '#orchestrator/status/answer.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import type { RecordLine } from './layout.ts'

export class PersistentActor {
  readonly id: ActorId
  readonly #write: AppendRecord
  readonly #lines: RecordLine[]
  // The lines the record has left to replay. A decision is replayed by the machine itself, so it is not
  // queued: only its count is kept, so that it is not recorded twice.
  readonly #pending: RecordLine[]
  #decisionsLogged: number
  // A record is live once its replay is over: its steps run on the runner, and humans may send it events.
  // Unusual pattern: a lane is kept by its step, and any plain step, which runs alone, as undefined.
  readonly #live = new Set<StepId | undefined>()
  #waiting: (() => void)[] = []
  #settling = false
  // One record's lines are committed one at a time, in order.
  #written = Promise.resolve()

  constructor(id: ActorId, { lines, write }: { lines: RecordLine[]; write: AppendRecord }) {
    this.id = id
    this.#write = write
    this.#lines = lines
    this.#pending = lines.filter((line) => line.kind !== 'start' && line.kind !== 'decision')
    this.#decisionsLogged = lines.filter((line) => line.kind === 'decision').length
  }

  get pending(): readonly RecordLine[] {
    return this.#pending
  }

  get replaying(): boolean {
    return this.#pending.length > 0
  }

  take(line: RecordLine): void {
    this.#pending.splice(this.#pending.indexOf(line), 1)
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

  lineNumber(line: RecordLine): number {
    return this.#lines.indexOf(line) + 1
  }

  replayedResultLine({ step, attempt }: { step: StepId; attempt: number }): number | undefined {
    const replayed = this.#lines.find(
      (line) =>
        line.kind === 'result' && line.step === step && line.attempt === attempt && !this.#pending.includes(line),
    )
    return replayed === undefined ? undefined : this.lineNumber(replayed)
  }

  logRecord(line: RecordLine): Promise<void> {
    this.#written = this.#written.then(() => this.#write(this.id, line))
    return this.#written
  }

  logDecisions(decisions: Decision[]): void {
    for (const decision of decisions.slice(this.#decisionsLogged)) {
      void this.logRecord({ kind: 'decision', decision })
    }
    this.#decisionsLogged = Math.max(this.#decisionsLogged, decisions.length)
  }

  logged(): Promise<void> {
    return this.#written
  }

  get settling(): boolean {
    return this.#settling
  }

  // TODO: two lanes of one ticket share this mark, and the first to finish clears it (#132).
  async whileSettling(write: () => Promise<void>): Promise<void> {
    this.#settling = true
    try {
      await write()
    } finally {
      this.#settling = false
    }
  }

  isLive(request: StepRequest): boolean {
    return this.#live.has(laneStep(request))
  }

  goesLive(request: StepRequest): void {
    this.#live.add(laneStep(request))
  }
}

const laneStep = ({ laneOf, ref }: StepRequest) => (laneOf === undefined ? undefined : ref.step)
