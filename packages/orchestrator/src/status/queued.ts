import { FEATURE_ACTOR_ID, ticketActorId } from '#orchestrator/feature/feature.ts'
import type { ActorView } from './standing.ts'
import type { FeatureView } from './status.ts'

export type WorkspaceQueue = ReadonlyMap<string, number>

export function queuedView(view: ActorView, place: number | undefined): ActorView {
  return view.state === 'running' && place !== undefined ? { ...view, state: 'queued', place } : view
}

export function queuedFeature(view: FeatureView, queue: WorkspaceQueue): FeatureView {
  return {
    ...view,
    upstream: queuedView(view.upstream, queue.get(FEATURE_ACTOR_ID)),
    tickets: view.tickets.map((ticket) => {
      const { ticket: id, trackerKey } = ticket
      const at = { ticket: id, ...(trackerKey !== undefined && { trackerKey }) }
      return { ...queuedView(ticket, queue.get(ticketActorId(id))), ...at }
    }),
  }
}
