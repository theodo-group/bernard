import { ActorId, type TicketActorId } from '@bernard/contracts/actor-id'
import type { TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import { type RecordLine, recordedEvent } from '#orchestrator/record/layout.ts'
import type { PersistentActor } from '#orchestrator/record/persistent-actor.ts'
import type { RecordReplay } from '#orchestrator/record/replay.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { snapshotOf, stepOf } from '#orchestrator/status/status.ts'
import { Delivery } from './delivery.ts'

/** A human event for the feature, or for one of its tickets. */
export type FeatureCommand = HumanEvent | { type: 'ticket'; ticket: TicketId; event: HumanEvent }

export const commandTo = ({ ticket }: ActorId, event: HumanEvent): FeatureCommand =>
  ticket === undefined ? event : { type: 'ticket', ticket, event }

interface Sent {
  actorId: ActorId
  event: HumanEvent
  sent: FeatureCommand
}

export async function sendCommand(replay: RecordReplay, command: FeatureCommand): Promise<void> {
  const actor = replay.actor()
  const { feature } = replay.actorId
  const actorId = command.type === 'ticket' ? ActorId.forTicket(feature, command.ticket) : replay.actorId
  const event = command.type === 'ticket' ? command.event : command
  const fanned = fannedOf(replay, command)
  const sent = withParked(command, fanned)
  const fannedEvent: HumanEvent = command.type === 'block' ? { ...command, byFeature: true } : event
  const actors = [actorId, ...fanned].map(replay.actorOf)
  assertReplayed(actors)
  assertTaken(replay, { actorId, actors, event, sent })
  replay.progressed = true
  const snapshot = actor.getSnapshot()
  const line: RecordLine = {
    kind: 'event',
    event: recordedEvent(sent.type === 'ticket' ? sent.event : sent, stepOf(snapshot, actorId)),
  }
  // The lines are queued and the actors take the event in the same tick as the check: a ticket that
  // reached DONE meanwhile is gone, and a line written for it could never be replayed.
  const fannedLine = (ticketActorId: TicketActorId): RecordLine => ({
    kind: 'event',
    event: recordedEvent(fannedEvent, stepOf(snapshot, ticketActorId)),
  })
  const writes = [
    replay.actorOf(actorId).logRecord(line),
    ...fanned.map((ticketActorId) => replay.actorOf(ticketActorId).logRecord(fannedLine(ticketActorId))),
  ]
  actor.send(sent)
  for (const ticketActorId of fanned) {
    actor.send(commandTo(ticketActorId, fannedEvent))
  }
  await Promise.all(writes)
}

const takes = (replay: RecordReplay, { actorId, event }: { actorId: ActorId; event: HumanEvent }) =>
  snapshotOf(replay.actor().getSnapshot(), actorId)?.can(event) === true

// A feature block parks the tickets that run: each finds the event in its own record. A feature retry
// revives those the block parked and that no human retried or blocked by hand since.
function fannedOf(replay: RecordReplay, command: FeatureCommand): TicketActorId[] {
  const snapshot = replay.actor().getSnapshot()
  const delivery = new Delivery(snapshot.context)
  const refsOf = (tickets: TicketId[]) => tickets.map((ticket) => ActorId.forTicket(replay.actorId.feature, ticket))
  if (command.type === 'block') {
    return refsOf(delivery.running()).filter((actorId) => takes(replay, { actorId, event: command }))
  }
  if (command.type === 'ticket' && command.event.type === 'fresh') {
    return refsOf(delivery.startedDependents(command.ticket)).filter((actorId) =>
      takes(replay, { actorId, event: command.event }),
    )
  }
  if (command.type === 'retry') {
    return refsOf(delivery.parked()).filter(
      (actorId) =>
        takes(replay, { actorId, event: command }) &&
        snapshotOf(snapshot, actorId)?.context.blocked?.byFeature === true,
    )
  }
  return []
}

function assertReplayed(actors: PersistentActor[]): void {
  for (const actor of actors) {
    if (actor.replaying) {
      throw new Error(`the record of ${actor.id.name} is still being replayed`)
    }
  }
}

function assertTaken(replay: RecordReplay, { actorId, actors, event, sent }: Sent & { actors: PersistentActor[] }) {
  if (event.type === 'block') {
    const takesBlock =
      actorId.ticket === undefined ? replay.actor().getSnapshot().can(sent) : takes(replay, { actorId, event })
    if (actors.some((actor) => actor.settling) || !takesBlock) {
      throw new Error(`${actorId.name} takes no block now`)
    }
  }
  if (event.type === 'fresh' && (actorId.ticket === undefined || !takes(replay, { actorId, event }))) {
    throw new Error(`${actorId.name} takes no fresh start now`)
  }
  if (event.type === 'allow') {
    if (actorId.ticket === undefined || !takes(replay, { actorId, event })) {
      throw new Error(`${actorId.name} takes no allow now`)
    }
    AllowedPaths.parse(event.paths)
  }
}

function withParked(command: FeatureCommand, parked: TicketActorId[]): FeatureCommand {
  return command.type === 'block' && parked.length > 0
    ? { ...command, parked: parked.map(({ ticket }) => ticket) }
    : command
}
