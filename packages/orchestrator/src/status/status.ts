import { type FeatureName, StepId, type TicketId } from '@bernard/contracts/ids'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { BLOCK, StateName, TICKETS_STEP } from '@bernard/contracts/step/step'
import type { TrackerEvent } from '@bernard/contracts/tracker'
import type { InspectionEvent } from 'xstate'
import { Delivery } from '#orchestrator/feature/delivery.ts'
import {
  FEATURE_ACTOR_ID,
  type FeatureContext,
  TICKET_ACTOR_PREFIX,
  TRACKING,
  ticketActorId,
} from '#orchestrator/feature/feature.ts'
import { retrySteps } from '#orchestrator/graph/retry-steps.ts'
import { nextAttempt } from '#orchestrator/step/history.ts'
import { stepStateOf } from '#orchestrator/step/state.ts'
import type { StepContext, StepOutcome } from '#orchestrator/step/step.ts'
import type { HumanEvent } from './answer.ts'
import type { ActorView, GateEvent, WaitingView } from './standing.ts'

export type WorkspaceQueue = ReadonlyMap<string, number>

/**
 * The active states of a pipeline snapshot as dotted paths, e.g. `spec-review`. State values are
 * built from the project's pipeline, so they are read through paths rather than typed `matches()`.
 */
export function activePaths(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (typeof value !== 'object' || value === null) {
    return []
  }
  return Object.entries(value).flatMap(([key, child]) => {
    const below = activePaths(child)
    return below.length === 0 ? [key] : below.map((path) => `${key}.${path}`)
  })
}

export function insideGraph(value: unknown): string[] {
  return activePaths(value).map((path) => path.slice(path.indexOf('.') + 1))
}

/** Whether the snapshot is at `path` or inside it: `isAt(s, 'spec')` holds while the spec is reviewed. */
export function isAt(snapshot: { value: unknown }, path: string): boolean {
  return activePaths(snapshot.value).some((active) => active === path || active.startsWith(`${path}.`))
}

/** One event of each type a gate may wait on, to ask the snapshot which ones it takes. */
const GATE_EVENTS: Extract<HumanEvent, { type: GateEvent }>[] = [
  { type: 'gate.approved' },
  { type: 'gate.changesRequested', feedback: '' },
  { type: 'pr.merged' },
  { type: 'step.completed', outcome: { result: 'passed', decisions: [] } },
]

/** A feature as its records leave it: its own steps, then each of its tickets. */
export interface FeatureView {
  feature: FeatureName
  /** The tracker issue the feature started from. */
  trackerKey?: string
  upstream: ActorView
  delivering?: true
  tickets: (ActorView & { ticket: TicketId; trackerKey?: string })[]
}

/** The snapshot of a pipeline actor as the views read it: a ticket's, or the feature's with its tickets. */
export interface ActorSnapshot {
  status: string
  value: unknown
  context: StepContext
  getMeta: () => Record<string, { kind?: unknown } | undefined>
  /** Whether the snapshot takes the event. */
  can: (event: HumanEvent) => boolean
}

export interface FeatureSnapshot extends ActorSnapshot {
  context: FeatureContext
  /** The ticket machines under their {@link ticketActorId}, beside the actors that run the feature's own steps. */
  children: Record<string, { getSnapshot: () => ActorSnapshot | { status: string } } | undefined>
}

/** The snapshot of an inspection event when it is a pipeline actor's: the feature's, or one of its tickets'. */
export function pipelineSnapshot(event: InspectionEvent): { actor: string; snapshot: ActorSnapshot } | undefined {
  if (event.type !== '@xstate.snapshot') {
    return undefined
  }
  const actor = 'id' in event.actorRef && typeof event.actorRef.id === 'string' ? event.actorRef.id : ''
  if (actor !== FEATURE_ACTOR_ID && !actor.startsWith(TICKET_ACTOR_PREFIX)) {
    return undefined
  }
  return isActorSnapshot(event.snapshot) ? { actor, snapshot: event.snapshot } : undefined
}

// WARNING: inspection events are untyped; the context is trusted once the snapshot is a machine's, since the
// feature and ticket ids are only given to the pipeline's machines.
function isActorSnapshot(snapshot: object): snapshot is ActorSnapshot {
  return 'value' in snapshot && 'context' in snapshot && 'getMeta' in snapshot && 'can' in snapshot
}

/** Where one actor stands, read from its snapshot. */
export function actorView(snapshot: ActorSnapshot, paths = activePaths(snapshot.value)): ActorView {
  const { status, context } = snapshot
  if (status === 'done') {
    return { state: 'done' }
  }
  const [path = ''] = paths
  // The step is the state's first segment, or the lane's of a parallel step. A ticket out of failures waits in `BLOCK`, the step that ran out the
  // one that sent it back; a human block names its step.
  const state = StateName.parse(path.split('.')[0])
  if (state === BLOCK && context.blocked !== undefined) {
    return {
      state: 'waiting',
      step: context.blocked.step,
      on: 'retry',
      reason: context.blocked.reason,
      ...retryStepsOf(snapshot),
    }
  }
  if (state === BLOCK) {
    return failuresView(snapshot)
  }
  const lane = waitingLane(snapshot, paths)
  const step = lane?.step ?? state
  const { crashes, last, error } = stepStateOf(context, step)
  const failed = error !== undefined && { error }
  const leaf = (lane?.path ?? path).split('.').at(-1)
  if (leaf === 'awaitingAnswers') {
    return { state: 'waiting', step, on: 'answers', decisions: last?.decisions ?? [] }
  }
  if (leaf === 'failed' || leaf === 'blocked') {
    return { state: 'waiting', step, on: 'retry', ...failed, ...restoredOf(last), ...retryStepsOf(snapshot) }
  }
  if (leaf !== 'running' && Object.values(snapshot.getMeta()).some((node) => node?.kind === 'gate')) {
    const accepts = GATE_EVENTS.filter((event) => snapshot.can(event)).map((event) => event.type)
    return { state: 'waiting', step, on: 'human', accepts }
  }
  const attempt = nextAttempt(context, step)
  return { state: 'running', step, attempt, crashes }
}

/**
 * The first lane of a parallel step that waits on a human. Only a lane's path has three segments or more:
 * `<parallel>.<lane>.<lane>` for a gate, then the states of the step the lane is at.
 */
function waitingLane(snapshot: ActorSnapshot, paths: string[]): { step: StepId; path: string } | undefined {
  const meta = Object.entries(snapshot.getMeta())
  return paths.flatMap((path) => {
    const segments = path.split('.')
    if (segments.length < 3) {
      return []
    }
    if (meta.some(([node, own]) => own?.kind === 'gate' && node.endsWith(`.${path}`))) {
      return [{ step: StepId.parse(segments.at(-1)), path }]
    }
    const leaf = segments.at(-1)
    return leaf === 'awaitingAnswers' || leaf === 'blocked' ? [{ step: StepId.parse(segments.at(-2)), path }] : []
  })[0]
}

const restoredOf = (last: StepOutcome | undefined) =>
  last?.restored === undefined || last.restored.length === 0 ? undefined : { restored: last.restored }

function failuresView(snapshot: ActorSnapshot): ActorView {
  const { context } = snapshot
  const step = context.failures?.[0]?.step.id ?? context.resume
  const { error, last } = step === undefined ? {} : stepStateOf(context, step)
  return {
    state: 'waiting',
    step: step ?? BLOCK,
    on: 'retry',
    ...(error !== undefined && { error }),
    ...restoredOf(last),
    ...retryStepsOf(snapshot),
  }
}

function retryStepsOf(snapshot: ActorSnapshot): { graph: string; retrySteps: StepId[] } | undefined {
  const { graph, pipeline } = snapshot.context
  const declared = graph === undefined ? undefined : deliveryGraphs(pipeline.delivery)[graph]
  const steps =
    declared === undefined ? [] : retrySteps(declared).filter((from) => snapshot.can({ type: 'retry', from }))
  return graph === undefined || steps.length === 0 ? undefined : { graph, retrySteps: steps }
}

/** The feature once its tickets are delivered, or held by a human: it waits for a retry. */
function deliveryView({ held }: Pick<FeatureContext, 'held'>): ActorView {
  return held === undefined
    ? { state: 'done' }
    : { state: 'waiting', step: TICKETS_STEP, on: 'retry', reason: held.reason }
}

function upstreamView(snapshot: ActorSnapshot & { context: Pick<FeatureContext, 'held'> }): ActorView {
  const { value, context } = snapshot
  if (isAt({ value }, TRACKING)) {
    return { state: 'tracking' }
  }
  if (isAt({ value }, 'delivering')) {
    return deliveryView(context)
  }
  return isAt({ value }, 'done') ? { state: 'done' } : actorView(snapshot)
}

export function viewOf(actor: string, snapshot: ActorSnapshot): ActorView {
  return actor === FEATURE_ACTOR_ID ? upstreamView(snapshot) : actorView(snapshot, insideGraph(snapshot.value))
}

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

export function waitingOf(actor: string, snapshot: ActorSnapshot): WaitingView | undefined {
  const view = viewOf(actor, snapshot)
  return view.state === 'waiting' ? view : undefined
}

/** The feature's actor, and each of its tickets: done, not started yet, or where its own actor stands. */
export function featureView(feature: FeatureName, snapshot: FeatureSnapshot): FeatureView {
  const { context } = snapshot
  const delivery = new Delivery(context)
  return {
    feature,
    ...(context.trackerKey !== undefined && { trackerKey: context.trackerKey }),
    upstream: upstreamView(snapshot),
    ...(isAt(snapshot, 'delivering') && { delivering: true as const }),
    tickets: context.tickets.map((delivered) => {
      const { id, trackerKey } = delivered
      const ticket = { ticket: id, ...(trackerKey !== undefined && { trackerKey }) }
      const child = ticketSnapshot(snapshot, id)
      if (delivery.isDone(id)) {
        return { ...ticket, state: 'done' }
      }
      if (child === undefined) {
        return { ...ticket, state: 'not started', after: delivery.waitingFor(delivered) }
      }
      return { ...ticket, ...actorView(child, insideGraph(child.value)) }
    }),
  }
}

/** The event each tracker issue of the feature is at: the feature's own, and each of its tickets' with a key. */
export function trackerEvents(view: FeatureView): { trackerKey: string; event: TrackerEvent }[] {
  const events: { trackerKey: string; event: TrackerEvent }[] = []
  if (view.trackerKey !== undefined) {
    const event =
      view.upstream.state !== 'done'
        ? trackerEventOf(view.upstream)
        : view.delivering !== true && view.tickets.every((ticket) => ticket.state === 'done')
          ? 'done'
          : 'started'
    if (event !== undefined) {
      events.push({ trackerKey: view.trackerKey, event })
    }
  }
  for (const ticket of view.tickets) {
    const event = trackerEventOf(ticket)
    if (ticket.trackerKey !== undefined && event !== undefined) {
      events.push({ trackerKey: ticket.trackerKey, event })
    }
  }
  return events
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

/** The snapshot of a ticket's machine, once the feature has started it. */
export function ticketSnapshot(snapshot: FeatureSnapshot, ticket: TicketId): ActorSnapshot | undefined {
  const child = snapshot.children[ticketActorId(ticket)]?.getSnapshot()
  return child !== undefined && 'context' in child ? child : undefined
}

export function stepOf(snapshot: FeatureSnapshot, ticket: TicketId | undefined): StepId | undefined {
  const target = ticket === undefined ? snapshot : ticketSnapshot(snapshot, ticket)
  if (target === undefined) {
    return undefined
  }
  const view = viewOf(ticket === undefined ? FEATURE_ACTOR_ID : ticketActorId(ticket), target)
  if (view.state !== 'running' && view.state !== 'left' && view.state !== 'waiting') {
    return undefined
  }
  const step = StepId.safeParse(view.step)
  return step.success ? step.data : undefined
}
