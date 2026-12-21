import type { RecordLine } from './record/layout.ts'
import type { Records } from './records.ts'
import type { ActorView } from './standing.ts'
import type { FeatureView } from './status.ts'

export function withStartingEvents(view: FeatureView, records: Records): FeatureView {
  return {
    ...view,
    upstream: startedOn(view.upstream, records.feature),
    tickets: view.tickets.map((ticket) => startedOn(ticket, records.tickets[ticket.ticket] ?? [])),
  }
}

function startedOn<View extends ActorView>(actor: View, lines: RecordLine[]): View {
  const last = lines.findLast((line) => line.kind !== 'decision')
  return actor.state === 'running' && last?.kind === 'event' ? { ...actor, startedOn: last.event.type } : actor
}
