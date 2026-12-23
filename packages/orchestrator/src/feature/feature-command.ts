import { ActorId, type TicketActorId } from '@bernard/contracts/actor-id'
import type { TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import { type RecordLine, recordedEvent } from '#orchestrator/record/layout.ts'
import type { PersistentActor } from '#orchestrator/record/persistent-actor.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { snapshotOf, stepOf } from '#orchestrator/status/status.ts'
import type { FeatureRun } from './feature-run.ts'

/** A human event for the feature, or for one of its tickets. */
export type FeatureCommand = HumanEvent | { type: 'ticket'; ticket: TicketId; event: HumanEvent }

export const commandTo = ({ ticket }: ActorId, event: HumanEvent): FeatureCommand =>
  ticket === undefined ? event : { type: 'ticket', ticket, event }

interface Sent {
  actorId: ActorId
  event: HumanEvent
  sent: FeatureCommand
}

export async function sendCommand(run: FeatureRun, command: FeatureCommand): Promise<void> {
  const actor = run.actor
  const { feature } = run.actorId
  const actorId = command.type === 'ticket' ? ActorId.forTicket(feature, command.ticket) : run.actorId
  const event = command.type === 'ticket' ? command.event : command
  const fanned = fannedOf(run, command)
  const sent = withParked(command, fanned)
  const fannedEvent: HumanEvent = command.type === 'block' ? { ...command, byFeature: true } : event
  const actors = [actorId, ...fanned].map((id) => run.actorOf(id))
  assertReplayed(actors)
  assertTaken(run, { actorId, actors, event, sent })
  run.progressed = true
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
    run.actorOf(actorId).logRecord(line),
    ...fanned.map((ticketActorId) => run.actorOf(ticketActorId).logRecord(fannedLine(ticketActorId))),
  ]
  actor.send(sent)
  for (const ticketActorId of fanned) {
    actor.send(commandTo(ticketActorId, fannedEvent))
  }
  await Promise.all(writes)
}

const takes = (run: FeatureRun, { actorId, event }: { actorId: ActorId; event: HumanEvent }) =>
  snapshotOf(run.actor.getSnapshot(), actorId)?.can(event) === true

// A feature block parks the tickets that run: each finds the event in its own record. A feature retry
// revives those the block parked and that no human retried or blocked by hand since.
function fannedOf(run: FeatureRun, command: FeatureCommand): TicketActorId[] {
  const snapshot = run.actor.getSnapshot()
  const delivery = run.delivery
  const refsOf = (tickets: TicketId[]) => tickets.map((ticket) => ActorId.forTicket(run.actorId.feature, ticket))
  if (command.type === 'block') {
    return refsOf(delivery.running()).filter((actorId) => takes(run, { actorId, event: command }))
  }
  if (command.type === 'ticket' && command.event.type === 'fresh') {
    return refsOf(delivery.startedDependents(command.ticket)).filter((actorId) =>
      takes(run, { actorId, event: command.event }),
    )
  }
  if (command.type === 'retry') {
    return refsOf(delivery.parked()).filter(
      (actorId) =>
        takes(run, { actorId, event: command }) && snapshotOf(snapshot, actorId)?.context.blocked?.byFeature === true,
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

function assertTaken(run: FeatureRun, { actorId, actors, event, sent }: Sent & { actors: PersistentActor[] }) {
  if (event.type === 'block') {
    const takesBlock = actorId.ticket === undefined ? run.actor.getSnapshot().can(sent) : takes(run, { actorId, event })
    if (actors.some((actor) => actor.settling) || !takesBlock) {
      throw new Error(`${actorId.name} takes no block now`)
    }
  }
  if (event.type === 'fresh' && (actorId.ticket === undefined || !takes(run, { actorId, event }))) {
    throw new Error(`${actorId.name} takes no fresh start now`)
  }
  if (event.type === 'allow') {
    if (actorId.ticket === undefined || !takes(run, { actorId, event })) {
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
