import { passPath } from '@bernard/contracts/graph'
import { StepId, type TicketId } from '@bernard/contracts/ids'
import type { RecordedPipeline } from '@bernard/contracts/recorded-pipeline'
import { expandRecorded } from '@bernard/orchestrator/history/graph'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import type { AttemptRef, RunSummary, StepStatus } from './summary.ts'

// WARNING: the server must not import from src/: its bundle has no React.
export function stepsOf(
  { run, pipeline }: { run: string; pipeline: Extract<PastTraceEvent, { type: 'run.pipeline' }> | undefined },
  events: PastTraceEvent[],
) {
  const last = new Map<StepId, StepStatus>()
  const attempts = new Map<StepId, AttemptRef>()
  for (const event of events) {
    if (event.type === 'step.start' && event.ticket === undefined) {
      last.set(event.step, 'running')
      attempts.set(event.step, { run, id: event.attemptId })
    } else if (event.type === 'step.end' && event.ticket === undefined) {
      last.set(event.step, event.error === undefined ? (event.outcome?.result ?? 'crashed') : 'crashed')
    }
  }
  const upstream = pipeline === undefined ? [] : upstreamOf(pipeline.recorded)
  const steps = [...upstream, ...[...last.keys()].filter((step) => !upstream.includes(step))]
  return steps.map((step) => ({ step, status: last.get(step), lastAttempt: attempts.get(step) }))
}

function upstreamOf(pipeline: RecordedPipeline): StepId[] {
  const { start, steps } = expandRecorded(pipeline.upstream, pipeline.delivery.segments)
  if (start === undefined) {
    return []
  }
  const { path, rest } = passPath({ start, steps })
  return [...path, ...rest].flatMap((id) => StepId.safeParse(id).data ?? [])
}

export function ticketsOf(run: string, events: PastTraceEvent[]): RunSummary['tickets'] {
  const attempts = new Map<TicketId, AttemptRef>()
  for (const event of events) {
    if (event.type === 'step.start' && event.ticket !== undefined) {
      attempts.set(event.ticket, { run, id: event.attemptId })
    }
  }
  const tickets = events.findLast(
    (event) => event.type === 'tickets' || (event.type === 'step.end' && event.outcome?.tickets !== undefined),
  )
  const refs =
    tickets?.type === 'tickets' ? tickets.tickets : tickets?.type === 'step.end' ? tickets.outcome?.tickets : []
  return (refs ?? []).map(({ id, title }) => ({ id, title, lastAttempt: attempts.get(id) }))
}
