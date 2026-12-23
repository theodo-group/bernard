import type { TicketId } from '@bernard/contracts/ids'
import type { Decision, HumanEvent } from '#orchestrator/status/answer.ts'
import { humanEvent, type RecordLine } from './layout.ts'

export type ActorEvent = HumanEvent | { type: 'ticket.landed'; ticket: TicketId }

export function eventOf(line: RecordLine): ActorEvent | undefined {
  if (line.kind === 'event') {
    return humanEvent(line.event)
  }
  return line.kind === 'landed' ? { type: 'ticket.landed', ticket: line.ticket } : undefined
}

export function canTake(snapshot: unknown, event: ActorEvent): boolean {
  if (typeof snapshot !== 'object' || snapshot === null || !('can' in snapshot)) {
    return false
  }
  return typeof snapshot.can === 'function' && snapshot.can(event) === true
}

export function decisionsOf(snapshot: unknown): Decision[] {
  if (typeof snapshot !== 'object' || snapshot === null || !('context' in snapshot)) {
    return []
  }
  const { context } = snapshot
  if (typeof context !== 'object' || context === null || !('decisions' in context)) {
    return []
  }
  return Array.isArray(context.decisions) ? context.decisions : []
}
