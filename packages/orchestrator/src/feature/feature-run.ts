import { ActorId } from '@bernard/contracts/actor-id'
import { TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { Actor } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import type { AppendRecord } from '#orchestrator/ports.ts'
import type { RecordLine } from '#orchestrator/record/layout.ts'
import { PersistentActor } from '#orchestrator/record/persistent-actor.ts'
import type { Records, Start } from '#orchestrator/record/records.ts'
import { type FeatureView, featureView, snapshotOf } from '#orchestrator/status/status.ts'
import { Delivery } from './delivery.ts'
import type { createFeatureMachine } from './feature.ts'
import { type FeatureCommand, sendCommand } from './feature-command.ts'

type FeatureMachine = Actor<ReturnType<typeof createFeatureMachine>>

export class FeatureRun {
  readonly actorId: ActorId
  /** The name of the pipeline the feature runs on, as the config declares it, kept in the record (IDR pipeline-graph). */
  readonly name: string
  /** The pipeline the feature runs on: the one it started with. */
  readonly pipeline: Pipeline
  readonly observing: boolean
  /** The machine of the feature, not started yet. */
  readonly machine: FeatureMachine
  // Until a live step ends or a human sends an event, every step the machines ask for follows from the records
  // alone: the stopped run had started it.
  progressed: boolean
  readonly #append: AppendRecord
  readonly #actors = new Map<string, PersistentActor>()
  #divergence: Error | undefined

  constructor(
    {
      actorId,
      start,
      records,
      observing,
      append,
    }: { actorId: ActorId; start: Start; records: Records | undefined; observing: boolean; append: AppendRecord },
    machineOf: (run: FeatureRun) => FeatureMachine,
  ) {
    this.actorId = actorId
    this.name = start.name
    this.pipeline = start.pipeline
    this.observing = observing
    this.progressed = records === undefined
    this.#append = append
    for (const [ticket, lines] of Object.entries(records?.tickets ?? {})) {
      this.#addActor(ActorId.forTicket(actorId.feature, TicketId.parse(ticket)), lines)
    }
    this.#addActor(actorId, records?.feature ?? [])
    this.machine = machineOf(this)
  }

  get delivery(): Delivery {
    return new Delivery(this.machine.getSnapshot().context)
  }

  actorOf(actorId: ActorId): PersistentActor {
    return this.#actors.get(actorId.name) ?? this.#addActor(actorId, [])
  }

  view(): FeatureView {
    return featureView(this.machine.getSnapshot())
  }

  /** Records the event in its actor's record, then sends it. Refused while that record is still replayed. */
  send(command: FeatureCommand): Promise<void> {
    return sendCommand(this, command)
  }

  async land(ticket: TicketId): Promise<void> {
    const feature = this.actorOf(this.actorId)
    const pending = feature.pending.some((line) => line.kind === 'landed' && line.ticket === ticket)
    if (pending || this.delivery.hasLanded(ticket)) {
      return
    }
    const written = feature.logRecord({ kind: 'landed', ticket })
    this.machine.send({ type: 'ticket.landed', ticket })
    await written
  }

  /** The records that still have lines to replay: `feature`, or a ticket's id. */
  replaying(): string[] {
    return this.#namesOf((actor) => actor.replaying)
  }

  settling(): string[] {
    return this.#namesOf((actor) => actor.settling)
  }

  /** Why the replay stopped the run: a record that does not match the machines. */
  divergence(): Error | undefined {
    return this.#divergence
  }

  diverge(error: Error): Error {
    this.#divergence ??= error
    queueMicrotask(() => this.machine.stop())
    return error
  }

  /** Settles once every line sent so far to a record, or to all of them, is committed. */
  async settled(record?: string): Promise<void> {
    const actors = record === undefined ? [...this.#actors.values()] : [this.#actors.get(record)]
    await Promise.all(actors.map((actor) => actor?.logged()))
  }

  #namesOf(matches: (actor: PersistentActor) => boolean): string[] {
    return [...this.#actors.values()].filter(matches).map(({ id }) => id.name)
  }

  #addActor(actorId: ActorId, lines: RecordLine[]): PersistentActor {
    const actor = new PersistentActor(actorId, {
      lines,
      write: (id, line) => this.#write(id, line),
      snapshot: () => snapshotOf(this.machine.getSnapshot(), actorId),
    })
    this.#actors.set(actorId.name, actor)
    return actor
  }

  async #write(actorId: ActorId, line: RecordLine): Promise<void> {
    // Warning: a line written after a lost one leaves a record no resume can replay: the run stops, and writes no more.
    if (this.#divergence !== undefined) {
      return
    }
    try {
      await this.#append(actorId, line)
    } catch (error) {
      this.diverge(new Error(`a ${line.kind} line of ${actorId.name}'s record was not written: ${messageOf(error)}`))
    }
  }
}
