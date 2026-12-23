import { ActorRef, type TicketActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Tracker } from '@bernard/contracts/tracker'
import type { TrackLive } from '@bernard/orchestrator/ports'
import type { TicketRef } from '@bernard/orchestrator/ticket/ticket-ref'
import { messageOf } from '#cli/errors.ts'

export type TrackReport =
  | { kind: 'create'; ref: TicketActorRef; trackerKey?: string; error?: string }
  | { kind: 'link'; from: string; to: string; error?: string }

export function reportTo({
  trace,
  say,
  warn,
}: {
  trace: (entry: { type: 'tracker.create'; ticket: TicketId; trackerKey?: string; error?: string }) => void
  say: (line: string) => void
  warn: (line: string) => void
}): (report: TrackReport) => void {
  return (report) => {
    if (report.kind === 'create') {
      trace({
        type: 'tracker.create',
        ticket: report.ref.ticket,
        ...(report.trackerKey !== undefined && { trackerKey: report.trackerKey }),
        ...(report.error !== undefined && { error: report.error }),
      })
      say(
        report.error === undefined
          ? `${report.ref.label}: created ${report.trackerKey}`
          : `${report.ref.label}: no issue created: ${report.error}`,
      )
    } else if (report.error === undefined) {
      say(`${report.from} blocks ${report.to}: linked`)
    } else {
      warn(`${report.from} blocks ${report.to}: not linked: ${report.error}`)
    }
  }
}

export function trackTickets(
  tracker: Tracker,
  {
    feature,
    trackerKey,
    readTicketFile,
    report,
  }: {
    feature: FeatureName
    trackerKey: string | undefined
    readTicketFile: (ref: TicketActorRef) => Promise<string | undefined>
    report: (report: TrackReport) => void
  },
): TrackLive {
  const createIssue = (ref: TicketActorRef, ticket: TicketRef) =>
    readTicketFile(ref).then((markdown) =>
      tracker.create({
        title: ticket.title ?? ticket.id,
        markdown: markdown ?? '',
        ...(trackerKey !== undefined && { parent: trackerKey }),
      }),
    )
  return async (missing, { tickets, recorded, created }) => {
    const keys = new Map<TicketId, string>()
    for (const ticket of tickets) {
      if (ticket.trackerKey !== undefined) {
        keys.set(ticket.id, ticket.trackerKey)
      }
    }
    const createdByFactory = new Set<TicketId>(recorded)
    for (const ticket of missing) {
      const ref = ActorRef.forTicket(feature, ticket.id)
      const key = await createIssue(ref, ticket).catch((error: unknown) => {
        report({ kind: 'create', ref, error: messageOf(error) })
      })
      if (key !== undefined) {
        keys.set(ticket.id, key)
        createdByFactory.add(ticket.id)
        report({ kind: 'create', ref, trackerKey: key })
        await created(ticket.id, key)
      }
    }
    for (const { from, to } of pairsToLink(tickets, { keys, createdByFactory })) {
      await tracker.link({ from, to }).then(
        () => report({ kind: 'link', from, to }),
        (error: unknown) => report({ kind: 'link', from, to, error: messageOf(error) }),
      )
    }
  }
}

function pairsToLink(
  tickets: TicketRef[],
  { keys, createdByFactory }: { keys: Map<TicketId, string>; createdByFactory: Set<TicketId> },
): { from: string; to: string }[] {
  return tickets.flatMap((ticket) =>
    ticket.dependsOn.flatMap((dependency) => {
      const from = keys.get(dependency)
      const to = keys.get(ticket.id)
      return from === undefined ||
        to === undefined ||
        !(createdByFactory.has(dependency) || createdByFactory.has(ticket.id))
        ? []
        : [{ from, to }]
    }),
  )
}
