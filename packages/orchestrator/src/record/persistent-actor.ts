import type { ActorId } from '@bernard/contracts/actor-id'
import { StepId, type TicketId } from '@bernard/contracts/ids'
import type { ActorRefLike } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import {
  type AppendRecord,
  ReplayedCrash,
  StepCrash,
  StepNotFoundError,
  type StepRecorder,
  type TrackRecorder,
} from '#orchestrator/ports.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import type { ActorView } from '#orchestrator/status/standing.ts'
import { type ActorSnapshot, viewOf } from '#orchestrator/status/status.ts'
import { type Checkout, checkoutOf } from '#orchestrator/step/checkout.ts'
import type { ScopeVerdict, SessionOutcome, StepRequest, StepRun } from '#orchestrator/step/step.ts'
import { ActorRecord } from './actor-record.ts'
import { type RecordLine, recordedEvent } from './layout.ts'
import { type AttemptLine, crashLine, resultLine, scopeLine } from './lines.ts'
import { parked } from './parked.ts'
import { type ActorEvent, canTake, decisionsOf, eventOf } from './replayed-events.ts'
import type { RunProgress } from './run-progress.ts'
import { type TrackOptions, trackRecorder } from './track-recorder.ts'

type StepWork = Parameters<StepRecorder['run']>[1]
type ScopeWork = Parameters<StepRecorder['check']>[1]

interface ActorMachine {
  snapshot: () => ActorSnapshot | undefined
  send: (event: ActorEvent) => void
}

export class PersistentActor {
  readonly id: ActorId
  readonly #machine: ActorMachine
  readonly #record: ActorRecord
  readonly #progress: RunProgress
  // The steps this run started on the runner.
  // Unusual pattern: a lane is kept by its step, and any plain step, which runs alone, as undefined.
  readonly #live = new Set<StepId | undefined>()
  #settling = false
  #sending = false

  constructor(
    id: ActorId,
    {
      lines,
      write,
      machine,
      progress,
    }: { lines: RecordLine[]; write: AppendRecord; machine: ActorMachine; progress: RunProgress },
  ) {
    this.id = id
    this.#machine = machine
    this.#record = new ActorRecord(id, { lines, write })
    this.#progress = progress
  }

  get snapshot(): ActorSnapshot | undefined {
    return this.#machine.snapshot()
  }

  get view(): ActorView | undefined {
    const { snapshot } = this
    return snapshot === undefined ? undefined : viewOf(snapshot)
  }

  get step(): StepId | undefined {
    const { view } = this
    if (view?.state !== 'running' && view?.state !== 'left' && view?.state !== 'waiting') {
      return undefined
    }
    const step = StepId.safeParse(view.step)
    return step.success ? step.data : undefined
  }

  checkout(): Checkout | undefined {
    const { snapshot } = this
    return snapshot === undefined ? undefined : checkoutOf(snapshot.context)
  }

  takes(event: HumanEvent): boolean {
    return this.snapshot?.can(event) === true
  }

  get replaying(): boolean {
    return this.#record.replaying
  }

  get linesToReplay(): number {
    return this.#record.linesToReplay
  }

  get settling(): boolean {
    return this.#settling
  }

  settled(): Promise<void> {
    return this.#record.written()
  }

  receive(event: HumanEvent): Promise<void> {
    const written = this.#record.append({ kind: 'event', event: recordedEvent(event, this.step) })
    this.#machine.send(event)
    return written
  }

  async land(ticket: TicketId): Promise<void> {
    if (this.#record.landsLater(ticket)) {
      return
    }
    const written = this.#record.append({ kind: 'landed', ticket })
    this.#machine.send({ type: 'ticket.landed', ticket })
    await written
  }

  run(request: StepRequest, { live, rejoin, signal }: StepWork): Promise<SessionOutcome> {
    return this.#replayOr(request, {
      kinds: ['result', 'crash'],
      signal,
      replay: (line) => this.#replayStep(request, line),
      live: () => {
        const stopped = !this.#progress.progressed && !this.#live.has(laneStep(request))
        this.#live.add(laneStep(request))
        return this.#runLive(request, { work: stopped ? rejoin : live, signal })
      },
    })
  }

  check(request: StepRequest, { live, signal }: ScopeWork): Promise<ScopeVerdict> {
    return this.#replayOr(request, {
      kinds: ['scope'],
      signal,
      replay: (line) => this.#replayScope(request, line),
      live: () => {
        this.#live.add(laneStep(request))
        return this.#checkLive(request, { check: live, signal })
      },
    })
  }

  tracks(options: TrackOptions): TrackRecorder {
    return trackRecorder(this.#record, { ...options, progress: this.#progress })
  }

  follow(
    machine: ActorRefLike,
    { snapshot, holdsBack }: { snapshot: unknown; holdsBack: (event: ActorEvent) => boolean },
  ): void {
    this.#record.appendDecisions(decisionsOf(snapshot))
    this.#replayEvents(machine, holdsBack)
  }

  // Sends a record's next line to its actor once the actor can take it. Sending moves the actor, whose next
  // snapshot asks for the line after.
  #replayEvents(machine: ActorRefLike, holdsBack: (event: ActorEvent) => boolean): void {
    const { next: line } = this.#record
    const event = line === undefined ? undefined : eventOf(line)
    if (line === undefined || event === undefined || this.#sending) {
      return
    }
    if (!canTake(machine.getSnapshot(), event) || holdsBack(event)) {
      return
    }
    this.#sending = true
    // Warning: a macrotask, not a microtask: the step whose result was just replayed has to settle before the event reaches the machine.
    setTimeout(() => {
      this.#record.take(line)
      machine.send(event)
      this.#sending = false
      this.#replayEvents(machine, holdsBack)
    })
  }

  // Warning: replay is ordered by the ticks a step takes: an `await` added here changes which step settles first.
  async #replayOr<Settled>(
    request: StepRequest,
    {
      kinds,
      signal,
      replay,
      live,
    }: {
      kinds: AttemptLine['kind'][]
      signal: AbortSignal | undefined
      replay: (line: RecordLine) => Settled
      live: () => Promise<Settled>
    },
  ): Promise<Settled> {
    while (this.#record.holdsBack(request, kinds)) {
      await this.#record.eventTaken()
      if (signal?.aborted === true) {
        return parked()
      }
    }
    if (this.#record.interrupts(request)) {
      return parked()
    }
    const line = this.#record.lineOf(request, kinds)
    if (line !== undefined) {
      return replay(line)
    }
    return this.#progress.observing ? parked() : live()
  }

  #replayStep({ ref }: StepRequest, line: RecordLine): SessionOutcome {
    if ((line.kind !== 'result' && line.kind !== 'crash') || line.step !== ref.step || line.attempt !== ref.attempt) {
      throw this.#progress.diverge(this.#record.divergedFromStep(ref, line))
    }
    this.#record.take(line)
    if (line.kind === 'crash') {
      throw new ReplayedCrash(line.error)
    }
    return { ...line.outcome, ...(line.scopeCheck !== undefined && { scopeCheck: line.scopeCheck }) }
  }

  #replayScope({ ref }: StepRequest, line: RecordLine): ScopeVerdict {
    if (line.kind === 'scope' && line.step === ref.step && line.attempt === ref.attempt) {
      this.#record.take(line)
      if (line.error !== undefined) {
        throw new Error(line.error)
      }
      return line.outcome ?? { restart: true }
    }
    if (line.kind === 'result' && line.step === ref.step && line.attempt > ref.attempt) {
      return { restart: true }
    }
    throw this.#progress.diverge(this.#record.divergedFromScope(ref, line))
  }

  async #runLive(
    { ref }: StepRequest,
    { work, signal }: { work: (() => Promise<StepRun>) | undefined; signal: AbortSignal | undefined },
  ): Promise<SessionOutcome> {
    const stoppedMessage = 'the run stopped while the step ran'
    if (work === undefined) {
      const stopped = new Error(stoppedMessage)
      await this.#settle(crashLine(ref, { error: stopped }))
      throw stopped
    }
    let ran: StepRun
    try {
      ran = await work()
    } catch (error) {
      if (signal?.aborted === true) {
        throw error
      }
      const thrown = error instanceof StepNotFoundError ? new Error(stoppedMessage) : error
      await this.#record.append(
        crashLine(ref, { error: thrown, session: error instanceof StepCrash ? error.session : undefined }),
      )
      throw thrown
    }
    if (signal?.aborted !== true) {
      this.#progress.advance()
      await this.#settle(resultLine(ref, ran))
    }
    return ran.outcome
  }

  async #checkLive(
    { ref }: StepRequest,
    { check, signal }: { check: () => Promise<ScopeVerdict>; signal: AbortSignal | undefined },
  ): Promise<ScopeVerdict> {
    let verdict: ScopeVerdict
    try {
      verdict = await check()
    } catch (error) {
      if (signal?.aborted !== true) {
        await this.#settle(scopeLine(ref, { error: messageOf(error) }))
      }
      throw error
    }
    if (signal?.aborted !== true) {
      this.#progress.advance()
      await this.#settle(scopeLine(ref, 'restart' in verdict ? { restart: true } : { outcome: verdict }))
    }
    return verdict
  }

  // TODO: two lanes of one ticket share this mark, and the first to finish clears it (#132).
  async #settle(line: RecordLine): Promise<void> {
    this.#settling = true
    try {
      await this.#record.append(line)
    } finally {
      this.#settling = false
    }
  }
}

const laneStep = ({ laneOf, ref }: StepRequest) => (laneOf === undefined ? undefined : ref.step)
