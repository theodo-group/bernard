import { ActorId } from '@bernard/contracts/actor-id'
import type { AttemptId, TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { type LogLine, parseLogLine } from '#telemetry/log-line.ts'
import type { Telemetry } from '#telemetry/telemetry.ts'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import type { ActorSummary, PendingCall } from './summary.ts'

type StateEvent = Extract<PastTraceEvent, { type: 'state' }>
type StepStart = Extract<PastTraceEvent, { type: 'step.start' }>

const actorOf = (step: { ticket?: TicketId | undefined }): string => ActorId.machineIdOf(step.ticket)

const attemptOf = (start: StepStart) => ({
  step: start.step,
  attempt: start.attempt,
  id: start.attemptId,
  startedAt: start.at,
  ...(start.rejoined && { rejoined: true as const }),
})

type ActorTracking = {
  appeared: Set<string>
  states: Map<string, StateEvent>
  open: Map<string, StepStart>
  titles: Map<string, string | undefined>
}

function trackEvent(tracking: ActorTracking, event: PastTraceEvent) {
  const { appeared, states, open, titles } = tracking
  const tickets = event.type === 'tickets' ? event.tickets : event.type === 'step.end' ? event.outcome?.tickets : []
  for (const ticket of tickets ?? []) {
    titles.set(actorOf({ ticket: ticket.id }), ticket.title)
  }
  if (event.type === 'state') {
    appeared.add(event.actor)
    states.set(event.actor, event)
  } else if (event.type === 'step.start') {
    appeared.add(actorOf(event))
    open.set(AttemptRef.keyOf(event), event)
  } else if (event.type === 'step.end') {
    open.delete(AttemptRef.keyOf(event))
  }
}

function summaryOf(actor: string, tracking: ActorTracking): ActorSummary | undefined {
  const state = tracking.states.get(actor)
  const title = tracking.titles.get(actor)
  const start = [...tracking.open.values()].findLast((event) => actorOf(event) === actor)
  if (state) {
    return {
      actor,
      title,
      paths: state.paths.split(', ').filter(Boolean),
      view: state.view,
      since: state.at,
      attempt: start && attemptOf(start),
    }
  }
  return (
    start && {
      actor,
      title,
      paths: [],
      view: { state: 'running', step: start.step, attempt: start.attempt, crashes: 0 },
      since: start.at,
      attempt: attemptOf(start),
    }
  )
}

export function actorsOf(events: PastTraceEvent[]): ActorSummary[] {
  const tracking: ActorTracking = {
    appeared: new Set([ActorId.machineIdOf(undefined)]),
    states: new Map(),
    open: new Map(),
    titles: new Map(),
  }
  for (const event of events) {
    trackEvent(tracking, event)
  }
  return [...tracking.appeared].flatMap((actor) => summaryOf(actor, tracking) ?? [])
}

export async function withLastActivity(
  telemetry: Telemetry,
  { run, actors }: { run: string; actors: ActorSummary[] },
): Promise<ActorSummary[]> {
  const read = async (attempt: AttemptId) => {
    const lines = ((await telemetry.read(run, { kind: 'attempt-log', attempt })) ?? []).map(parseLogLine)
    const lastActivityAt = lines.findLast((line) => line.at !== undefined)?.at
    return { lastActivityAt, waitingOn: waitingOn(lines) }
  }
  return Promise.all(
    actors.map(async (actor) =>
      actor.attempt ? { ...actor, attempt: { ...actor.attempt, ...(await read(actor.attempt.id)) } } : actor,
    ),
  )
}

function waitingOn(lines: LogLine[]): PendingCall | undefined {
  const last = lines.findLast((line) => line.kind !== 'meta')
  return last?.kind === 'tool' && last.at !== undefined ? { tool: last.tool, at: last.at } : undefined
}
