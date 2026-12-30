import type { SupervisorKind } from '@bernard/contracts/config'
import type { AttemptId, FeatureName, TicketId } from '@bernard/contracts/ids'
import { type DeliveryGraph, lanesOf, passPath } from '@bernard/contracts/pipeline/graph'
import { deliversTickets, downstreamGraph, upstreamGraph } from '@bernard/contracts/pipeline/pipeline'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { featureSlug } from '@bernard/telemetry/runs/feature-slug'
import { ticketOfActor } from '@bernard/telemetry/span-attributes'
import { type WorkAttribution, workAttribution } from '@bernard/telemetry/work-attribution'
import type { TFunction } from 'i18next'
import type {
  DecisionEvent,
  EnvironmentEvent,
  Failure,
  HumanEvent,
  Pipeline,
  RunEndEvent,
  RunPipelineEvent,
  StepOutcome,
  StepResult,
  TicketRef,
  TraceEvent,
  Usage,
} from './trace.ts'
import { abandonOpenWork, adoptWaitingWork, foldWork, type Work } from './work.ts'

/** A crashed attempt produced no valid outcome: an error, not a step result. */
export type AttemptStatus = StepResult | 'running' | 'crashed'

/** One attempt of a step: a harness session or a command, from its `step.start` to its `step.end`. */
export interface Attempt {
  run: string
  /** `<where>/<name>`, as the telemetry names the attempt. */
  id: AttemptId
  ticket?: TicketId | undefined
  step: string
  attempt: number
  laneOf?: string | undefined
  /** A harness session or a command. */
  kind?: 'agent' | 'command' | undefined
  /** The environment the attempt ran in, such as a Coder workspace. */
  where: string
  startedAt: string
  endedAt?: string | undefined
  /** The failed attempts that sent the ticket to this step. */
  failures?: Failure[] | undefined
  status: AttemptStatus
  outcome?: StepOutcome | undefined
  handoff?: Record<string, unknown> | undefined
  error?: string | undefined
  left?: true
  model?: string | undefined
  supervisor?: SupervisorKind | undefined
  rejoined: boolean
  /** What the attempt used, once it ended. */
  usage?: Usage | undefined
  /** A command's exit code, once it ended. */
  exitCode?: number | undefined
}

interface RunSegment {
  run: string
  start?: RunPipelineEvent | undefined
  end?: RunEndEvent | undefined
  human: HumanEvent[]
  lastAt?: string | undefined
}

export interface RunTrace {
  run: string
  events: TraceEvent[]
}

export interface RunView {
  feature?: FeatureName | undefined
  start?: RunPipelineEvent | undefined
  slug?: string | undefined
  end?: RunEndEvent | undefined
  runs: RunSegment[]
  attempts: Attempt[]
  /** Each actor's active state paths, by actor: `feature` or `ticket-<id>`. */
  actors: Record<string, string[]>
  views: Record<string, ActorView | undefined>
  work: Work[]
  decisions: DecisionEvent[]
  environments: EnvironmentEvent[]
  done: Set<string>
  /** The feature's tickets, once the `tickets` step passed. */
  tickets: TicketRef[]
}

function startedAttempt(
  view: RunView,
  { run, event }: { run: string; event: Extract<TraceEvent, { type: 'step.start' }> },
): Attempt {
  const attempt: Attempt = {
    run,
    id: event.attemptId,
    ticket: event.ticket,
    step: event.step,
    attempt: event.attempt,
    laneOf: event.request?.laneOf,
    kind: event.request && ('handoff' in event.request ? 'agent' : 'command'),
    where: event.where,
    startedAt: event.at,
    failures: event.request?.failures,
    model: event.model,
    supervisor: event.supervisor,
    rejoined: event.rejoined === true,
    status: 'running',
  }
  view.attempts.push(attempt)
  return attempt
}

function endAttempt(
  view: RunView,
  {
    run,
    event,
    attribution,
  }: { run: string; event: Extract<TraceEvent, { type: 'step.end' }>; attribution: WorkAttribution<AttemptId> },
) {
  const open = view.attempts.findLast(
    (a) =>
      a.run === run &&
      a.status === 'running' &&
      a.ticket === event.ticket &&
      a.step === event.step &&
      a.attempt === event.attempt,
  )
  if (!open) {
    return
  }
  attribution.attemptEnded({ ticket: open.ticket, attempt: open.id })
  Object.assign(open, {
    endedAt: event.at,
    outcome: event.outcome,
    handoff: event.handoff,
    error: event.error,
    usage: event.usage,
    exitCode: event.exitCode,
    model: event.model,
    status: event.error !== undefined ? 'crashed' : (event.outcome?.result ?? 'crashed'),
  })
  if (event.step === 'tickets' && event.outcome?.tickets) {
    view.tickets = event.outcome.tickets
  }
}

function crashOpenAttempts(view: RunView, { run, at }: { run: string; at: string | undefined }) {
  for (const attempt of view.attempts.filter((a) => a.run === run && a.status === 'running')) {
    attempt.status = 'crashed'
    attempt.left = true
    attempt.endedAt = at
  }
}

export function deriveRun(traces: RunTrace[], feature?: FeatureName): RunView {
  const view: RunView = {
    feature,
    runs: [],
    attempts: [],
    actors: {},
    views: {},
    work: [],
    decisions: [],
    environments: [],
    done: new Set(),
    tickets: [],
  }
  for (const [index, trace] of traces.entries()) {
    const segment: RunSegment = { run: trace.run, human: [] }
    const attribution = workAttribution<AttemptId>()
    view.runs.push(segment)
    for (const event of trace.events) {
      switch (event.type) {
        case 'run.pipeline':
          segment.start = event
          break
        case 'run.end':
          segment.end = event
          break
        case 'human':
          segment.human.push(event)
          break
        case 'state':
          view.actors[event.actor] = event.paths.split(', ').filter(Boolean)
          view.views[event.actor] = event.view
          attribution.moved(ticketOfActor(event.actor))
          break
        case 'decision':
          view.decisions.push(event)
          break
        case 'environment':
          view.environments.push(event)
          break
        case 'tickets':
          view.tickets = event.tickets
          break
        case 'ticket.done':
          view.done.add(event.ticket)
          break
        case 'step.start':
          view.views[event.ticket ? `ticket-${event.ticket}` : 'feature'] ??= {
            state: 'running',
            step: event.step,
            attempt: event.attempt,
            crashes: 0,
          }
          adoptWaitingWork(view, { attempt: startedAttempt(view, { run: trace.run, event }), attribution })
          break
        case 'step.end':
          endAttempt(view, { run: trace.run, event, attribution })
          break
        case 'work.queued':
        case 'work.start':
        case 'work.end':
          foldWork(view, { run: trace.run, event, attribution })
          break
        case 'warning':
        case 'tracker':
        case 'tracker.create':
          break
      }
    }
    segment.lastAt = trace.events.at(-1)?.at
    // A run that another one resumed stopped before its open attempts ended: they never will.
    if (index < traces.length - 1) {
      crashOpenAttempts(view, { run: trace.run, at: segment.lastAt })
      abandonOpenWork(view, { run: trace.run, at: segment.lastAt })
    }
  }
  view.start = view.runs[0]?.start
  view.slug = featureSlug(
    feature,
    traces.flatMap((trace) => trace.events),
  )
  view.end = view.runs.at(-1)?.end
  return view
}

/** The name of the graph a ticket goes through: the one it names, or the only one declared. */
export function graphOf(delivery: Pipeline['delivery'], ticket: TicketRef): string | undefined {
  const names = Object.keys(delivery.graphs)
  return ticket.graph ?? (names.length === 1 ? names[0] : undefined)
}

/** A graph's steps (a ticket's, or the feature's upstream) from `start` along `onPass`, then the detours: steps only failures or gates lead to. The lanes of a parallel step belong to it, by parallel step. */
export function graphLayout(graph: Pick<DeliveryGraph, 'start' | 'steps'>): {
  path: string[]
  detours: string[]
  lanes: Record<string, string[]>
} {
  const { path, rest } = passPath(graph)
  const lanes = lanesOf(graph)
  const inLanes = Object.values(lanes).flat()
  return { path, lanes, detours: rest.filter((step) => !inLanes.includes(step)) }
}

/** The graphs of the feature's lane: its upstream, then the downstream only when the upstream delivers tickets. */
export function featureGraphs(pipeline: Pipeline): { upstream: DeliveryGraph; downstream?: DeliveryGraph } {
  return {
    upstream: upstreamGraph(pipeline),
    ...(deliversTickets(pipeline) && { downstream: downstreamGraph(pipeline) }),
  }
}

/** Why an attempt ended as it did, or what sent the ticket to it. */
export function reasonOf(attempt: Attempt, t: TFunction): string {
  if (attempt.left) {
    return t('run.left')
  }
  if (attempt.error !== undefined) {
    return attempt.error
  }
  const failureClass = attempt.outcome?.failureClass
  if (failureClass && !attempt.outcome?.error?.startsWith(failureClass)) {
    return attempt.outcome?.error === undefined ? failureClass : `${failureClass} : ${attempt.outcome.error}`
  }
  if (attempt.outcome?.error) {
    return attempt.outcome.error
  }
  if (attempt.failures?.length) {
    const failures = attempt.failures.map(({ step, class: failureClass }) => `${step.id} (${failureClass ?? 'failed'})`)
    return t('run.sentBy', { failures: failures.join(', ') })
  }
  return ''
}

/** An attempt, as `?attempt=` names it: `<run>/<where>/<name>`, since each run numbers its attempts anew. */
export const attemptKey = (attempt: Pick<Attempt, 'run' | 'id'>) => `${attempt.run}/${attempt.id}`

export const supervisorLabel = (attempt: Pick<Attempt, 'supervisor'>, t: TFunction) =>
  attempt.supervisor === 'none' ? t('run.attached') : attempt.supervisor
