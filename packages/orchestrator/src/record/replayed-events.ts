import { ActorId } from '@bernard/contracts/actor-id'
import type { TicketId } from '@bernard/contracts/ids'
import type { ActorRefLike, InspectionEvent } from 'xstate'
import type { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import type { Decision, HumanEvent } from '#orchestrator/status/answer.ts'
import { snapshotOf } from '#orchestrator/status/status.ts'
import { humanEvent, type RecordLine } from './layout.ts'
import type { PersistentActor } from './persistent-actor.ts'

type ReplayedEvent = HumanEvent | { type: 'ticket.landed'; ticket: TicketId }

export function replayedEvents(run: FeatureRun): (event: InspectionEvent) => void {
  // Sends a record's next line to its actor once the actor can take it. Sending moves the actor, whose next
  // snapshot asks for the line after.
  const sending = new Set<string>()
  // A feature block replayed before a ticket it parked has started would hold back that ticket for good.
  const awaitsParked = (actorId: ActorId, event: ReplayedEvent) => {
    if (actorId.ticket !== undefined || event.type !== 'block') {
      return false
    }
    const snapshot = run.actor.getSnapshot()
    return !(event.parked ?? []).every(
      (id) => snapshotOf(snapshot, ActorId.forTicket(actorId.feature, id)) !== undefined,
    )
  }
  const replayEvents = (actor: PersistentActor, machine: ActorRefLike) => {
    const { name } = actor.id
    const [line] = actor.pending
    if (line === undefined || sending.has(name)) {
      return
    }
    const event = eventOf(line)
    if (event === undefined) {
      return
    }
    if (!canTake(machine.getSnapshot(), event) || awaitsParked(actor.id, event)) {
      return
    }
    sending.add(name)
    // Warning: a macrotask, not a microtask: the step whose result was just replayed has to settle before the event reaches the machine.
    setTimeout(() => {
      actor.take(line)
      machine.send(event)
      sending.delete(name)
      replayEvents(actor, machine)
    })
  }

  return (event) => {
    if (event.type !== '@xstate.snapshot') {
      return
    }
    const actorId = actorIdOf(run.actorId, event.actorRef)
    if (actorId === undefined) {
      return
    }
    const actor = run.actorOf(actorId)
    // Warning: the event's own snapshot and machine: the feature may not have committed this child yet.
    actor.logDecisions(decisionsOf(event.snapshot))
    replayEvents(actor, event.actorRef)
  }
}

function eventOf(line: RecordLine): ReplayedEvent | undefined {
  if (line.kind === 'event') {
    return humanEvent(line.event)
  }
  return line.kind === 'landed' ? { type: 'ticket.landed', ticket: line.ticket } : undefined
}

/** Whose record an actor's lines are in: the feature's, or a ticket's. */
function actorIdOf({ feature }: ActorId, actor: ActorRefLike): ActorId | undefined {
  return 'id' in actor && typeof actor.id === 'string' ? ActorId.ofMachine(actor.id, feature) : undefined
}

function canTake(snapshot: unknown, event: ReplayedEvent): boolean {
  if (typeof snapshot !== 'object' || snapshot === null || !('can' in snapshot)) {
    return false
  }
  return typeof snapshot.can === 'function' && snapshot.can(event) === true
}

function decisionsOf(snapshot: unknown): Decision[] {
  if (typeof snapshot !== 'object' || snapshot === null || !('context' in snapshot)) {
    return []
  }
  const { context } = snapshot
  if (typeof context !== 'object' || context === null || !('decisions' in context)) {
    return []
  }
  return Array.isArray(context.decisions) ? context.decisions : []
}
