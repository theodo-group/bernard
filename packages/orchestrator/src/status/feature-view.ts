import { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { TrackerEvent } from '@bernard/contracts/tracker'
import { Delivery, type TicketView } from '#orchestrator/feature/delivery.ts'
import type { RecordLine } from '#orchestrator/record/layout.ts'
import type { Records } from '#orchestrator/record/records.ts'
import { type ActorView, standing } from './standing.ts'
import { type FeatureSnapshot, isAt, snapshotOf, viewOf } from './status.ts'

export interface ViewedActor {
  actorId: ActorId
  actor: ActorView
  trackerKey?: string | undefined
  delivering: boolean
}

export interface FeatureStanding {
  feature: FeatureName
  /** The tracker issue the feature started from. */
  trackerKey?: string | undefined
  upstream: ActorView
  delivering?: boolean
  tickets: readonly TicketView[]
}

/** A feature as its records leave it: its own steps, then each of its tickets. */
export class FeatureView {
  readonly feature: FeatureName
  readonly trackerKey: string | undefined
  readonly upstream: ActorView
  readonly delivering: boolean
  readonly tickets: readonly TicketView[]

  constructor({ feature, trackerKey, upstream, delivering = false, tickets }: FeatureStanding) {
    this.feature = feature
    this.trackerKey = trackerKey
    this.upstream = upstream
    this.delivering = delivering
    this.tickets = tickets
  }

  /** The feature's actor, and each of its tickets: done, not started yet, or where its own actor stands. */
  static of(snapshot: FeatureSnapshot): FeatureView {
    const { context } = snapshot
    const { feature } = context.actorId
    const standingOf = (ticket: TicketId) => {
      const child = snapshotOf(snapshot, ActorId.forTicket(feature, ticket))
      return child === undefined ? undefined : viewOf(child)
    }
    return new FeatureView({
      feature,
      trackerKey: context.trackerKey,
      upstream: viewOf(snapshot),
      delivering: isAt(snapshot, 'delivering'),
      tickets: new Delivery(context).ticketViews(standingOf),
    })
  }

  get actorId(): ActorId {
    return new ActorId(this.feature)
  }

  /** The feature's own actor, then each ticket's, each as it stands: a running step no process drives is left. */
  actors({ driven = false }: { driven?: boolean } = {}): ViewedActor[] {
    const { actorId, upstream, trackerKey: featureKey, delivering } = this
    const tickets = this.tickets.map(({ ticket, trackerKey, ...actor }) => ({
      actorId: ActorId.forTicket(this.feature, ticket),
      actor,
      trackerKey,
      delivering: false,
    }))
    return [{ actorId, actor: upstream, trackerKey: featureKey, delivering }, ...tickets].map((viewed) => ({
      ...viewed,
      actor: standing(viewed.actor, { driven }),
    }))
  }

  actorOf({ ticket }: { ticket?: string | undefined }, options?: { driven?: boolean }): ViewedActor | undefined {
    return this.actors(options).find(({ actorId }) => actorId.ticket === ticket)
  }

  get isRunning(): boolean {
    return this.#states.includes('running')
  }

  get isWaiting(): boolean {
    return this.#states.includes('waiting')
  }

  // Warning: true while the last tickets still have to land: `delivering` tells the two apart.
  get isDone(): boolean {
    return this.#states.every((state) => state === 'done')
  }

  get doneTickets(): TicketId[] {
    return this.tickets.filter(({ state }) => state === 'done').map(({ ticket }) => ticket)
  }

  /** The event each tracker issue of the feature is at: the feature's own, and each of its tickets' with a key. */
  trackerEvents(): { trackerKey: string; event: TrackerEvent }[] {
    return this.actors().flatMap(({ actorId, actor, trackerKey }) => {
      const event = actorId.ticket === undefined ? this.#ownTrackerEvent() : trackerEventOf(actor)
      return trackerKey === undefined || event === undefined ? [] : [{ trackerKey, event }]
    })
  }

  withStartingEvents(records: Records): FeatureView {
    return new FeatureView({
      ...this,
      upstream: startedOn(this.upstream, records.feature),
      tickets: this.tickets.map((ticket) => startedOn(ticket, records.tickets[ticket.ticket] ?? [])),
    })
  }

  get #states(): ActorView['state'][] {
    return [this.upstream, ...this.tickets].map(({ state }) => state)
  }

  #ownTrackerEvent(): TrackerEvent | undefined {
    if (this.upstream.state !== 'done') {
      return trackerEventOf(this.upstream)
    }
    return !this.delivering && this.isDone ? 'done' : 'started'
  }
}

/** A step that runs is `started`, a gate is `inReview`, a park on answers or a retry is `blocked`. */
function trackerEventOf(view: ActorView): TrackerEvent | undefined {
  if (view.state === 'done') {
    return 'done'
  }
  if (view.state === 'running' || view.state === 'left') {
    return 'started'
  }
  if (view.state === 'waiting') {
    return view.on === 'human' ? 'inReview' : 'blocked'
  }
  return undefined
}

function startedOn<View extends ActorView>(actor: View, lines: RecordLine[]): View {
  const last = lines.findLast((line) => line.kind !== 'decision')
  return actor.state === 'running' && last?.kind === 'event' ? { ...actor, startedOn: last.event.type } : actor
}
