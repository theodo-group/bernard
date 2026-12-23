import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { ActorRefLike, InspectionEvent } from 'xstate'
import { actorOwner } from '#orchestrator/feature/actor-owner.ts'
import type { Decision, HumanEvent } from '#orchestrator/status/answer.ts'
import { ticketSnapshot } from '#orchestrator/status/status.ts'
import { humanEvent } from './layout.ts'
import type { RecordReplay } from './replay.ts'

type ReplayedEvent = HumanEvent | { type: 'ticket.landed'; ticket: TicketId }

export function replayedEvents(replay: RecordReplay): (event: InspectionEvent) => void {
  const { queue } = replay
  const featureName = new ActorRef(replay.feature).name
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
  const awaitsParked = (name: string, event: ReplayedEvent) => {
    if (name !== featureName || event.type !== 'block') {
      return false
    }
    const snapshot = replay.actor().getSnapshot()
    return !(event.parked ?? []).every((id) => ticketSnapshot(snapshot, id) !== undefined)
  }
  const replayEvents = (name: string, ref: ActorRefLike) => {
    if (sending.has(name)) {
      return
    }
    const event = nextEventOf(name)
    if (event === undefined) {
      return
    }
    if (!canTake(ref.getSnapshot(), event) || awaitsParked(name, event)) {
      return
    }
    sending.add(name)
    // Warning: a macrotask, not a microtask: the step whose result was just replayed has to settle before the event reaches the machine.
    setTimeout(() => {
      replay.takeEvent(name)
      ref.send(event)
      sending.delete(name)
      replayEvents(name, ref)
    })
  }

  const recordDecisions = (name: string, decisions: Decision[]) => {
    const recorded = replay.decisionsRecorded.get(name) ?? 0
    for (const decision of decisions.slice(recorded)) {
      void replay.append(name, { kind: 'decision', decision })
    }
    replay.decisionsRecorded.set(name, Math.max(recorded, decisions.length))
  }

  return (event) => {
    if (event.type !== '@xstate.snapshot') {
      return
    }
    const name = recordOf(replay.feature, event.actorRef)
    if (name === undefined) {
      return
    }
    recordDecisions(name, decisionsOf(event.snapshot))
    replayEvents(name, event.actorRef)
  }
}

/** The record an actor's lines are in: the feature's, or a ticket's. */
function recordOf(feature: FeatureName, ref: ActorRefLike): string | undefined {
  const id = 'id' in ref && typeof ref.id === 'string' ? ref.id : ''
  return actorOwner(feature, id)?.name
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
