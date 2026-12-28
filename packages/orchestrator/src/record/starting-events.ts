import type { ActorView } from '#orchestrator/status/standing.ts'
import type { FeatureView } from '#orchestrator/status/status.ts'
import type { RecordLine } from './layout.ts'
import type { Records } from './records.ts'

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
