import { innermost, type OwnerSpan } from './owner-spans.ts'
import { attributesOf } from './span-attributes.ts'
import type { TraceEvent } from './trace.ts'

type At = { at: Date; feature: OwnerSpan }

export function trackerEvents({
  tickets,
  refs,
}: {
  tickets: Map<string, OwnerSpan>
  refs: Map<string, { id: string; trackerKey?: string | undefined }>
}) {
  return {
    onTracker: (event: Extract<TraceEvent, { type: 'tracker' }>, { at, feature }: At) => {
      const ticket = [...refs.values()].find((ref) => ref.trackerKey === event.trackerKey)?.id
      const owner = (ticket === undefined ? undefined : tickets.get(ticket)) ?? feature
      innermost(owner).addEvent(
        'tracker',
        attributesOf({
          'bernard.tracker_key': event.trackerKey,
          'bernard.tracker.event': event.event,
          'bernard.tracker.status': event.status,
          'bernard.error': event.error === undefined ? undefined : true,
        }),
        at,
      )
    },
    onTrackerCreate: (event: Extract<TraceEvent, { type: 'tracker.create' }>, { at, feature }: At) => {
      innermost(tickets.get(event.ticket) ?? feature).addEvent(
        'tracker.create',
        attributesOf({
          'bernard.ticket': event.ticket,
          'bernard.tracker_key': event.trackerKey,
          'bernard.error': event.error === undefined ? undefined : true,
        }),
        at,
      )
    },
  }
}
