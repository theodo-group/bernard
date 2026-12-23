import { ActorId } from '@bernard/contracts/actor-id'
import type { TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import { recordedEvent } from '#orchestrator/record/layout.ts'
import type { PersistentActor } from '#orchestrator/record/persistent-actor.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import type { FeatureRun } from './feature-run.ts'

/** A human event for the feature, or for one of its tickets. */
export type FeatureCommand = HumanEvent | { type: 'ticket'; ticket: TicketId; event: HumanEvent }

export const commandTo = ({ ticket }: ActorId, event: HumanEvent): FeatureCommand =>
  ticket === undefined ? event : { type: 'ticket', ticket, event }

export async function sendCommand(run: FeatureRun, command: FeatureCommand): Promise<void> {
  const target = run.actorOf(
    command.type === 'ticket' ? ActorId.forTicket(run.actorId.feature, command.ticket) : run.actorId,
  )
  const event = command.type === 'ticket' ? command.event : command
  const fanned = fannedOf(run, command)
  const sent = withParked(command, fanned)
  const fannedEvent: HumanEvent = command.type === 'block' ? { ...command, byFeature: true } : event
  assertReplayed([target, ...fanned])
  assertTaken(target, { event, fanned })
  run.progressed = true
  // The lines are queued and the actors take the event in the same tick as the check: a ticket that
  // reached DONE meanwhile is gone, and a line written for it could never be replayed.
  const writes = [
    logEvent(target, sent.type === 'ticket' ? sent.event : sent),
    ...fanned.map((actor) => logEvent(actor, fannedEvent)),
  ]
  run.machine.send(sent)
  for (const actor of fanned) {
    run.machine.send(commandTo(actor.id, fannedEvent))
  }
  await Promise.all(writes)
}

const logEvent = (actor: PersistentActor, event: HumanEvent) =>
  actor.logRecord({ kind: 'event', event: recordedEvent(event, actor.step) })

// A feature block parks the tickets that run: each finds the event in its own record. A feature retry
// revives those the block parked and that no human retried or blocked by hand since.
function fannedOf(run: FeatureRun, command: FeatureCommand): PersistentActor[] {
  const { delivery } = run
  const taking = (tickets: TicketId[], event: HumanEvent) =>
    tickets
      .map((ticket) => run.actorOf(ActorId.forTicket(run.actorId.feature, ticket)))
      .filter((actor) => actor.takes(event))
  if (command.type === 'block') {
    return taking(delivery.running(), command)
  }
  if (command.type === 'ticket' && command.event.type === 'fresh') {
    return taking(delivery.startedDependents(command.ticket), command.event)
  }
  if (command.type === 'retry') {
    return taking(delivery.parked(), command).filter((actor) => actor.snapshot?.context.blocked?.byFeature === true)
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

function assertTaken(target: PersistentActor, { event, fanned }: { event: HumanEvent; fanned: PersistentActor[] }) {
  const { name, ticket } = target.id
  if (event.type === 'block' && ([target, ...fanned].some((actor) => actor.settling) || !target.takes(event))) {
    throw new Error(`${name} takes no block now`)
  }
  if (event.type === 'fresh' && (ticket === undefined || !target.takes(event))) {
    throw new Error(`${name} takes no fresh start now`)
  }
  if (event.type === 'allow') {
    if (ticket === undefined || !target.takes(event)) {
      throw new Error(`${name} takes no allow now`)
    }
    AllowedPaths.parse(event.paths)
  }
}

function withParked(command: FeatureCommand, parked: PersistentActor[]): FeatureCommand {
  return command.type === 'block' && parked.length > 0
    ? { ...command, parked: parked.flatMap(({ id }) => id.ticket ?? []) }
    : command
}
