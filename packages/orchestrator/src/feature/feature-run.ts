import { ActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { type Actor, createActor, type InspectionEvent } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import type { AppendRecord, CrashListener, StepRunner, TrackLive } from '#orchestrator/ports.ts'
import type { RecordLine } from '#orchestrator/record/layout.ts'
import { PersistentActor } from '#orchestrator/record/persistent-actor.ts'
import type { Records, Start } from '#orchestrator/record/records.ts'
import type { ActorEvent } from '#orchestrator/record/replayed-events.ts'
import { RunProgress } from '#orchestrator/record/run-progress.ts'
import { FeatureView } from '#orchestrator/status/feature-view.ts'
import { type FeatureSnapshot, snapshotOf } from '#orchestrator/status/status.ts'
import { Delivery } from './delivery.ts'
import { createFeatureMachine } from './feature.ts'
import { commandTo, type FeatureCommand, sendCommand } from './feature-command.ts'

export interface LaunchOptions {
  feature: FeatureName
  naming: BranchNaming
  runner: StepRunner
  append: AppendRecord
  inspect?: (event: InspectionEvent) => void
  onCrash?: CrashListener
  track?: TrackLive | undefined
}

interface Launched {
  start: Start
  records: Records | undefined
  observing?: boolean
  createsIssues?: boolean
}

export class FeatureRun {
  readonly actorId: ActorId
  /** The name of the pipeline the feature runs on, as the config declares it, kept in the record (IDR pipeline-graph). */
  readonly name: string
  /** The pipeline the feature runs on: the one it started with. */
  readonly pipeline: Pipeline
  readonly #machine: Actor<ReturnType<typeof createFeatureMachine>>
  readonly #progress: RunProgress
  readonly #append: AppendRecord
  readonly #actors = new Map<string, PersistentActor>()

  constructor(options: LaunchOptions, { start, records, observing = false, createsIssues = false }: Launched) {
    this.actorId = new ActorId(options.feature)
    this.name = start.name
    this.pipeline = start.pipeline
    this.#append = options.append
    this.#progress = new RunProgress({ observing, progressed: records === undefined, stop: () => this.stop() })
    for (const [ticket, lines] of Object.entries(records?.tickets ?? {})) {
      this.#addActor(ActorId.forTicket(options.feature, TicketId.parse(ticket)), lines)
    }
    this.#addActor(this.actorId, records?.feature ?? [])
    this.#machine = this.#createMachine(options, { start, createsIssues })
  }

  start(): void {
    this.#machine.start()
  }

  stop(): void {
    this.#machine.stop()
  }

  get snapshot(): FeatureSnapshot {
    return this.#machine.getSnapshot()
  }

  get delivery(): Delivery {
    return new Delivery(this.snapshot.context)
  }

  get isDone(): boolean {
    return this.snapshot.status === 'done'
  }

  get error(): string | undefined {
    return this.snapshot.context.error
  }

  get isReady(): boolean {
    return [...this.#actors.values()].every((actor) => !actor.replaying && !actor.settling)
  }

  /** Why the replay stopped the run: a record that does not match the machines. */
  get divergence(): Error | undefined {
    return this.#progress.divergence
  }

  actorOf(actorId: ActorId): PersistentActor {
    return this.#actors.get(actorId.name) ?? this.#addActor(actorId, [])
  }

  view(): FeatureView {
    return FeatureView.of(this.snapshot)
  }

  /** Records the event in its actor's record, then sends it. Refused while that record is still replayed. */
  async send(command: FeatureCommand): Promise<void> {
    await sendCommand(this, { command, taken: () => this.#progress.advance() })
  }

  async land(ticket: TicketId): Promise<void> {
    if (!this.delivery.hasLanded(ticket)) {
      await this.actorOf(this.actorId).land(ticket)
    }
  }

  /** The records that still have lines to replay: `feature`, or a ticket's id. */
  replaying(): string[] {
    return [...this.#actors.values()].filter((actor) => actor.replaying).map(({ id }) => id.name)
  }

  async replayed(): Promise<void> {
    for (let tick = 0; tick < 1000 && this.replaying().length > 0 && this.divergence === undefined; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (this.divergence !== undefined) {
      throw this.divergence
    }
    if (this.replaying().length > 0) {
      throw new Error(`records not replayed to the end: ${this.replaying().join(', ')}`)
    }
  }

  /** Settles once every line sent so far to a record, or to all of them, is committed. */
  async settled(actorId?: ActorId): Promise<void> {
    const actors = actorId === undefined ? [...this.#actors.values()] : [this.actorOf(actorId)]
    await Promise.all(actors.map((actor) => actor.settled()))
  }

  #createMachine(options: LaunchOptions, { start, createsIssues }: { start: Start; createsIssues: boolean }) {
    const { name: _name, pipeline, factory: _factory, ...input } = start
    const { actorId } = this
    return createActor(
      createFeatureMachine(pipeline, {
        runner: options.runner,
        recorder: {
          replaying: ({ ref }) => this.#progress.observing || this.actorOf(ref.actorId).replaying,
          run: (request, work) => this.actorOf(request.ref.actorId).run(request, work),
          check: (request, work) => this.actorOf(request.ref.actorId).check(request, work),
        },
        onCrash: options.onCrash,
        tracks: this.actorOf(actorId).tracks({
          live: options.track,
          createsIssues,
          replaying: () => this.replaying().length > 0,
        }),
      }),
      {
        id: actorId.machineId,
        input: { actorId, pipeline, naming: options.naming, ...input },
        inspect: (event) => {
          options.inspect?.(event)
          this.#follow(event)
        },
      },
    )
  }

  #follow(event: InspectionEvent): void {
    if (event.type !== '@xstate.snapshot' || !('id' in event.actorRef) || typeof event.actorRef.id !== 'string') {
      return
    }
    const actorId = ActorId.ofMachine(event.actorRef.id, this.actorId.feature)
    if (actorId === undefined) {
      return
    }
    // Warning: the event's own snapshot and machine: the feature may not have committed this child yet.
    this.actorOf(actorId).follow(event.actorRef, {
      snapshot: event.snapshot,
      holdsBack: (next) => actorId.ticket === undefined && this.#awaitsParked(next),
    })
  }

  // A feature block replayed before a ticket it parked has started would hold back that ticket for good.
  #awaitsParked(event: ActorEvent): boolean {
    return (
      event.type === 'block' &&
      (event.parked ?? []).some(
        (id) => this.actorOf(ActorId.forTicket(this.actorId.feature, id)).snapshot === undefined,
      )
    )
  }

  #addActor(actorId: ActorId, lines: RecordLine[]): PersistentActor {
    const actor = new PersistentActor(actorId, {
      lines,
      write: (id, line) => this.#write(id, line),
      machine: {
        snapshot: () => snapshotOf(this.snapshot, actorId),
        send: (event) => this.#machine.send(event.type === 'ticket.landed' ? event : commandTo(actorId, event)),
      },
      progress: this.#progress,
    })
    this.#actors.set(actorId.name, actor)
    return actor
  }

  async #write(actorId: ActorId, line: RecordLine): Promise<void> {
    // Warning: a line written after a lost one leaves a record no resume can replay: the run stops, and writes no more.
    if (this.divergence !== undefined) {
      return
    }
    try {
      await this.#append(actorId, line)
    } catch (error) {
      this.#progress.diverge(
        new Error(`a ${line.kind} line of ${actorId.name}'s record was not written: ${messageOf(error)}`),
      )
    }
  }
}
