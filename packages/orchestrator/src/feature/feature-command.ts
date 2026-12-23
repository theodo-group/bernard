import { ActorRef, type TicketActorRef } from '@bernard/contracts/actor-ref'
import type { TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import { type RecordLine, recordedEvent } from '#orchestrator/record/layout.ts'
import type { RecordReplay } from '#orchestrator/record/replay.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { snapshotOf, stepOf } from '#orchestrator/status/status.ts'
import { Delivery } from './delivery.ts'

/** A human event for the feature, or for one of its tickets. */
export type FeatureCommand = HumanEvent | { type: 'ticket'; ticket: TicketId; event: HumanEvent }

/** The command that sends a human event to an actor of the feature. */
export const commandTo = ({ ticket }: ActorRef, event: HumanEvent): FeatureCommand =>
  ticket === undefined ? event : { type: 'ticket', ticket, event }

interface Sent {
  ref: ActorRef
  event: HumanEvent
  sent: FeatureCommand
}

export async function sendCommand(replay: RecordReplay, command: FeatureCommand): Promise<void> {
  const actor = replay.actor()
  const { feature } = replay.ref
  const ref = command.type === 'ticket' ? ActorRef.forTicket(feature, command.ticket) : replay.ref
  const event = command.type === 'ticket' ? command.event : command
  const fanned = fannedOf(replay, command)
  const sent = withParked(command, fanned)
  const fannedEvent: HumanEvent = command.type === 'block' ? { ...command, byFeature: true } : event
  const names = [ref, ...fanned].map(({ name }) => name)
  assertReplayed(replay, names)
  assertTaken(replay, { ref, names, event, sent })
  for (const record of names) {
    replay.live.add(record)
  }
  replay.progressed = true
  const snapshot = actor.getSnapshot()
  const line: RecordLine = {
    kind: 'event',
    event: recordedEvent(sent.type === 'ticket' ? sent.event : sent, stepOf(snapshot, ref)),
  }
  // The lines are queued and the actors take the event in the same tick as the check: a ticket that
  // reached DONE meanwhile is gone, and a line written for it could never be replayed.
  const fannedLine = (ticketRef: TicketActorRef): RecordLine => ({
    kind: 'event',
    event: recordedEvent(fannedEvent, stepOf(snapshot, ticketRef)),
  })
  const writes = [
    replay.append(ref, line),
    ...fanned.map((ticketRef) => replay.append(ticketRef, fannedLine(ticketRef))),
  ]
  actor.send(sent)
  for (const ticketRef of fanned) {
    actor.send(commandTo(ticketRef, fannedEvent))
  }
  await Promise.all(writes)
}

const takes = (replay: RecordReplay, { ref, event }: { ref: ActorRef; event: HumanEvent }) =>
  snapshotOf(replay.actor().getSnapshot(), ref)?.can(event) === true

// A feature block parks the tickets that run: each finds the event in its own record. A feature retry
// revives those the block parked and that no human retried or blocked by hand since.
function fannedOf(replay: RecordReplay, command: FeatureCommand): TicketActorRef[] {
  const snapshot = replay.actor().getSnapshot()
  const refsOf = (tickets: TicketId[]) => tickets.map((ticket) => ActorRef.forTicket(replay.ref.feature, ticket))
  if (command.type === 'block') {
    const { started, done } = snapshot.context
    return refsOf(started.filter((ticket) => !done.includes(ticket))).filter((ref) =>
      takes(replay, { ref, event: command }),
    )
  }
  if (command.type === 'ticket' && command.event.type === 'fresh') {
    return refsOf(new Delivery(snapshot.context).startedDependents(command.ticket)).filter((ref) =>
      takes(replay, { ref, event: command.event }),
    )
  }
  if (command.type === 'retry') {
    return refsOf(snapshot.context.held?.tickets ?? []).filter(
      (ref) => takes(replay, { ref, event: command }) && snapshotOf(snapshot, ref)?.context.blocked?.byFeature === true,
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

function assertTaken(replay: RecordReplay, { ref, names, event, sent }: Sent & { names: string[] }) {
  if (event.type === 'block') {
    const takesBlock = ref.ticket === undefined ? replay.actor().getSnapshot().can(sent) : takes(replay, { ref, event })
    if (names.some((record) => replay.settling.has(record)) || !takesBlock) {
      throw new Error(`${ref.name} takes no block now`)
    }
  }
  if (event.type === 'fresh' && (ref.ticket === undefined || !takes(replay, { ref, event }))) {
    throw new Error(`${ref.name} takes no fresh start now`)
  }
  if (event.type === 'allow') {
    if (ref.ticket === undefined || !takes(replay, { ref, event })) {
      throw new Error(`${ref.name} takes no allow now`)
    }
    AllowedPaths.parse(event.paths)
  }
}

function withParked(command: FeatureCommand, parked: TicketActorRef[]): FeatureCommand {
  return command.type === 'block' && parked.length > 0
    ? { ...command, parked: parked.map(({ ticket }) => ticket) }
    : command
}
