import { ActorId } from '@bernard/contracts/actor-id'
import { TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { Actor } from 'xstate'
import { messageOf } from '#orchestrator/error-message.ts'
import type { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import type { AppendRecord } from '#orchestrator/ports.ts'
import { PersistentActor } from './persistent-actor.ts'
import type { Records } from './records.ts'

export interface RecordReplay {
  actorId: ActorId
  pipeline: Pipeline
  observing: boolean
  actor: () => Actor<ReturnType<typeof createFeatureMachine>>
  progressed: boolean
  divergence: Error | undefined
  actorOf: (actorId: ActorId) => PersistentActor
  replaying: () => string[]
  settling: () => string[]
  settled: (record?: string) => Promise<void>
  diverge: (error: Error) => Error
}

export function recordReplay(
  records: Records | undefined,
  run: Pick<RecordReplay, 'actorId' | 'pipeline' | 'observing' | 'actor'> & { append: AppendRecord },
): RecordReplay {
  const write: AppendRecord = async (actorId, line) => {
    // Warning: a line written after a lost one leaves a record no resume can replay: the run stops, and writes no more.
    if (replay.divergence !== undefined) {
      return
    }
    try {
      await run.append(actorId, line)
    } catch (error) {
      replay.diverge(new Error(`a ${line.kind} line of ${actorId.name}'s record was not written: ${messageOf(error)}`))
    }
  }

  const actors = new Map<string, PersistentActor>()
  for (const [ticket, lines] of Object.entries(records?.tickets ?? {})) {
    const actorId = ActorId.forTicket(run.actorId.feature, TicketId.parse(ticket))
    actors.set(actorId.name, new PersistentActor(actorId, { lines, write }))
  }
  actors.set(run.actorId.name, new PersistentActor(run.actorId, { lines: records?.feature ?? [], write }))
  const namesOf = (matches: (actor: PersistentActor) => boolean) =>
    [...actors.values()].filter(matches).map(({ id }) => id.name)

  const replay: RecordReplay = {
    ...run,
    // Until a live step ends or a human sends an event, every step the machines ask for follows from the records
    // alone: the stopped run had started it.
    progressed: records === undefined,
    divergence: undefined,
    actorOf: (actorId) => {
      const known = actors.get(actorId.name)
      if (known !== undefined) {
        return known
      }
      const actor = new PersistentActor(actorId, { lines: [], write })
      actors.set(actorId.name, actor)
      return actor
    },
    replaying: () => namesOf((actor) => actor.replaying),
    settling: () => namesOf((actor) => actor.settling),
    settled: async (record) => {
      await Promise.all(
        record === undefined ? [...actors.values()].map((actor) => actor.logged()) : [actors.get(record)?.logged()],
      )
    },
    diverge: (error) => {
      replay.divergence ??= error
      queueMicrotask(() => replay.actor().stop())
      return error
    },
  }
  return replay
}
