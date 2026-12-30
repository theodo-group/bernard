import { StepId, type TicketId } from '@bernard/contracts/ids'
import { passPath } from '@bernard/contracts/pipeline/graph'
import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import type { RecordedPipeline } from '@bernard/contracts/record/recorded-pipeline'
import { expandRecorded } from '@bernard/orchestrator/history/graph'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import type { AttemptRef, RunSummary, StepStatus } from './summary.ts'

const declaredStep = (step: StepId) => StepId.parse(step.split(CALL_SEPARATOR)[0])

export function gateWaitedAt(view: ActorView | undefined): StepId | undefined {
  const gate = view?.state === 'waiting' && view.on === 'human' ? StepId.safeParse(view.step).data : undefined
  return gate && declaredStep(gate)
}

export function withDetours(steps: StepId[], ran: StepId[]): StepId[] {
  const placed = [...steps]
  for (const [index, step] of ran.entries()) {
    if (!placed.includes(step)) {
      const before = ran[index - 1]
      placed.splice(before === undefined ? placed.length : placed.indexOf(before) + 1, 0, step)
    }
  }
  return placed
}

// WARNING: the server must not import from src/: its bundle has no React.
export function stepsOf(
  { run, pipeline }: { run: string; pipeline: Extract<PastTraceEvent, { type: 'run.pipeline' }> | undefined },
  events: PastTraceEvent[],
) {
  const last = new Map<StepId, StepStatus>()
  const attempts = new Map<StepId, AttemptRef>()
  const ran = new Set<StepId>()
  for (const event of events) {
    const gate = gateOf(event)
    if (gate !== undefined) {
      ran.add(gate)
      // WARNING: a command that fails to route to its segment's gate would show the whole call failed.
      last.delete(gate)
    } else if (event.type === 'step.start' && event.ticket === undefined) {
      const step = declaredStep(event.step)
      ran.add(step)
      last.set(step, 'running')
      attempts.set(step, { run, id: event.attemptId })
    } else if (event.type === 'step.end' && event.ticket === undefined) {
      last.set(declaredStep(event.step), endOf(event))
    }
  }
  const steps = withDetours(pipeline === undefined ? [] : passPathOf(pipeline.recorded), [...ran])
  const upstream = Object.keys(pipeline?.recorded.upstream.steps ?? {})
  return steps.map((step) => ({
    step,
    downstream: (upstream.length > 0 && !upstream.includes(step)) || undefined,
    status: last.get(step),
    lastAttempt: attempts.get(step),
  }))
}

const gateOf = (event: PastTraceEvent) =>
  event.type === 'state' && event.actor === 'feature' ? gateWaitedAt(event.view) : undefined

const endOf = ({ error, outcome }: Extract<PastTraceEvent, { type: 'step.end' }>): StepStatus =>
  error === undefined ? (outcome?.result ?? 'crashed') : 'crashed'

function passPathOf(pipeline: RecordedPipeline): StepId[] {
  const { start, steps } = expandRecorded(pipeline.upstream, pipeline.delivery.segments)
  if (start === undefined) {
    return []
  }
  const { path } = passPath({ start, steps })
  return [...new Set(path.flatMap((id) => StepId.safeParse(id).data ?? []).map(declaredStep))]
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
