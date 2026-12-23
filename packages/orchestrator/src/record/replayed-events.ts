import { ActorId } from '@bernard/contracts/actor-id'
import type { TicketId } from '@bernard/contracts/ids'
import type { ActorRefLike, InspectionEvent } from 'xstate'
import type { Decision, HumanEvent } from '#orchestrator/status/answer.ts'
import { snapshotOf } from '#orchestrator/status/status.ts'
import { humanEvent } from './layout.ts'
import type { RecordReplay } from './replay.ts'

type ReplayedEvent = HumanEvent | { type: 'ticket.landed'; ticket: TicketId }

export function replayedEvents(replay: RecordReplay): (event: InspectionEvent) => void {
  const { queue } = replay
  // Sends a record's next line to its actor once the actor can take it. Sending moves the actor, whose next
  // snapshot asks for the line after.
  const sending = new Set<string>()
  const nextEventOf = (name: string): ReplayedEvent | undefined => {
    const next = queue(name)[0]
    if (next?.kind === 'event') {
      return humanEvent(next.event)
    }
    return next?.kind === 'landed' ? { type: 'ticket.landed', ticket: next.ticket } : undefined
  }
  // A feature block replayed before a ticket it parked has started would hold back that ticket for good.
  const awaitsParked = (actorId: ActorId, event: ReplayedEvent) => {
    if (actorId.ticket !== undefined || event.type !== 'block') {
      return false
    }
    const snapshot = replay.actor().getSnapshot()
    return !(event.parked ?? []).every(
      (id) => snapshotOf(snapshot, ActorId.forTicket(actorId.feature, id)) !== undefined,
    )
  }
  const replayEvents = (actorId: ActorId, actor: ActorRefLike) => {
    const { name } = actorId
    if (sending.has(name)) {
      return
    }
    const event = nextEventOf(name)
    if (event === undefined) {
      return
    }
    if (!canTake(actor.getSnapshot(), event) || awaitsParked(actorId, event)) {
      return
    }
    sending.add(name)
    // Warning: a macrotask, not a microtask: the step whose result was just replayed has to settle before the event reaches the machine.
    setTimeout(() => {
      replay.takeEvent(name)
      actor.send(event)
      sending.delete(name)
      replayEvents(actorId, actor)
    })
  }

  const recordDecisions = (actorId: ActorId, decisions: Decision[]) => {
    const { name } = actorId
    const recorded = replay.decisionsRecorded.get(name) ?? 0
    for (const decision of decisions.slice(recorded)) {
      void replay.append(actorId, { kind: 'decision', decision })
    }
    replay.decisionsRecorded.set(name, Math.max(recorded, decisions.length))
  }

  return (event) => {
    if (event.type !== '@xstate.snapshot') {
      return
    }
    const actorId = actorIdOf(replay.actorId, event.actorRef)
    if (actorId === undefined) {
      return
    }
    recordDecisions(actorId, decisionsOf(event.snapshot))
    replayEvents(actorId, event.actorRef)
  }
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
