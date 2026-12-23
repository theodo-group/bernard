import { ActorRef } from '@bernard/contracts/actor-ref'
import type { TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import { type RecordLine, recordedEvent } from '#orchestrator/record/layout.ts'
import type { RecordReplay } from '#orchestrator/record/replay.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { stepOf, ticketSnapshot } from '#orchestrator/status/status.ts'
import { Delivery } from './delivery.ts'

/** A human event for the feature, or for one of its tickets. */
export type FeatureCommand = HumanEvent | { type: 'ticket'; ticket: TicketId; event: HumanEvent }

interface Sent {
  ticket: TicketId | undefined
  event: HumanEvent
  sent: FeatureCommand
}

export async function sendCommand(replay: RecordReplay, command: FeatureCommand): Promise<void> {
  const actor = replay.actor()
  const ticket = command.type === 'ticket' ? command.ticket : undefined
  const event = command.type === 'ticket' ? command.event : command
  const { name } = new ActorRef(replay.feature, ticket)
  const fanned = fannedOf(replay, command)
  const sent = withParked(command, fanned)
  const fannedEvent: HumanEvent = command.type === 'block' ? { ...command, byFeature: true } : event
  const names = [name, ...fanned]
  assertReplayed(replay, names)
  assertTaken(replay, { name, names, ticket, event, sent })
  for (const record of names) {
    replay.live.add(record)
  }
  replay.progressed = true
  const snapshot = actor.getSnapshot()
  const line: RecordLine = {
    kind: 'event',
    event: recordedEvent(sent.type === 'ticket' ? sent.event : sent, stepOf(snapshot, ticket)),
  }
  // The lines are queued and the actors take the event in the same tick as the check: a ticket that
  // reached DONE meanwhile is gone, and a line written for it could never be replayed.
  const fannedLine = (id: TicketId): RecordLine => ({
    kind: 'event',
    event: recordedEvent(fannedEvent, stepOf(snapshot, id)),
  })
  const writes = [replay.append(name, line), ...fanned.map((id) => replay.append(id, fannedLine(id)))]
  actor.send(sent)
  for (const id of fanned) {
    actor.send({ type: 'ticket', ticket: id, event: fannedEvent })
  }
  await Promise.all(writes)
}

const takes = (replay: RecordReplay, { id, event }: { id: TicketId; event: HumanEvent }) =>
  ticketSnapshot(replay.actor().getSnapshot(), id)?.can(event) === true

// A feature block parks the tickets that run: each finds the event in its own record. A feature retry
// revives those the block parked and that no human retried or blocked by hand since.
function fannedOf(replay: RecordReplay, command: FeatureCommand): TicketId[] {
  const snapshot = replay.actor().getSnapshot()
  if (command.type === 'block') {
    return snapshot.context.started.filter(
      (id) => !snapshot.context.done.includes(id) && takes(replay, { id, event: command }),
    )
  }
  if (command.type === 'ticket' && command.event.type === 'fresh') {
    return new Delivery(snapshot.context)
      .startedDependents(command.ticket)
      .filter((id) => takes(replay, { id, event: command.event }))
  }
  if (command.type === 'retry') {
    return (snapshot.context.held?.tickets ?? []).filter(
      (id) =>
        takes(replay, { id, event: command }) && ticketSnapshot(snapshot, id)?.context.blocked?.byFeature === true,
    )
  }
  return []
}

function assertReplayed(replay: RecordReplay, names: string[]): void {
  for (const record of names) {
    if (replay.queue(record).length > 0) {
      throw new Error(`the record of ${record} is still being replayed`)
    }
  }
}

function assertTaken(
  replay: RecordReplay,
  { name, names, ticket, event, sent }: Sent & { name: string; names: string[] },
) {
  if (event.type === 'block') {
    const takesBlock =
      ticket === undefined ? replay.actor().getSnapshot().can(sent) : takes(replay, { id: ticket, event })
    if (names.some((record) => replay.settling.has(record)) || !takesBlock) {
      throw new Error(`${name} takes no block now`)
    }
  }
  if (event.type === 'fresh' && (ticket === undefined || !takes(replay, { id: ticket, event }))) {
    throw new Error(`${name} takes no fresh start now`)
  }
  if (event.type === 'allow') {
    if (ticket === undefined || !takes(replay, { id: ticket, event })) {
      throw new Error(`${name} takes no allow now`)
    }
    AllowedPaths.parse(event.paths)
  }
}

function withParked(command: FeatureCommand, parked: TicketId[]): FeatureCommand {
  return command.type === 'block' && parked.length > 0 ? { ...command, parked } : command
}
