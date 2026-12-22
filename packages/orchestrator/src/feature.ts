import type { BranchNaming } from '@bernard/contracts/branch-naming'
import { type FeatureName, StepId, type TicketId } from '@bernard/contracts/ids'
import {
  deliversTickets,
  deliveryGraphs,
  downstreamGraph,
  type Pipeline,
  ticketLands,
  upstreamGraph,
} from '@bernard/contracts/pipeline'
import { BLOCK, DELIVER, DONE, TICKETS_STEP } from '@bernard/contracts/step'
import {
  assertEvent,
  assign,
  type DoneActorEvent,
  type ErrorActorEvent,
  enqueueActions,
  fromPromise,
  sendTo,
  setup,
} from 'xstate'
import type { HumanEvent } from './answer.ts'
import { messageOf } from './error-message.ts'
import { type FailureBudgetContext, failureBudgetImplementations } from './failure/budget.ts'
import type { Route } from './failure/edges.ts'
import { graphStates, parallelLeaves, topSteps } from './graph-states.ts'
import { type LanesContext, laneImplementations } from './lane-implementations.ts'
import type { MachineTypes } from './machine-types.ts'
import type { TrackedKeys } from './ports.ts'
import { withAttempt } from './step/history.ts'
import { type MachineOptions, stepImplementations } from './step/implementations.ts'
import { parkedNode } from './step/node.ts'
import { stepStateOf, withStepState } from './step/state.ts'
import { createTicketMachine, type TicketOutput } from './ticket.ts'
import { type DeliveredTicket, INVALID_TICKETS, type TicketRef, validTickets } from './ticket-ref.ts'

export interface FeatureContext extends FailureBudgetContext, LanesContext {
  tickets: DeliveredTicket[]
  started: TicketId[]
  done: TicketId[]
  merged: TicketId[]
  /** The tickets whose graph ends on `merge` whose landing on their merge target is done. */
  landed: TicketId[]
  /** Set while a human blocks the feature's delivery: no ticket starts, and a retry revives `tickets`, those it parked. */
  held?: { reason: string; tickets: TicketId[] } | undefined
  error?: string
}

export interface FeatureInput {
  feature: FeatureName
  pipeline: Pipeline
  naming: BranchNaming
  /** The slug of a feature branch named before the run: the branch keeps it (ADR-0029). */
  slug?: string
  /** The tracker issue the feature started from. */
  trackerKey?: string
  /** The feature input: the issue's summary and description, in Markdown. */
  input?: string
}

type TicketDone = DoneActorEvent<TicketOutput, `${typeof TICKET_ACTOR_PREFIX}${string}`>

export type FeatureEvent =
  | HumanEvent
  /** Routes a human event to one ticket's machine. */
  | { type: 'ticket'; ticket: TicketId; event: HumanEvent }
  | TicketDone
  | ErrorActorEvent<unknown, typeof TRACK_ACTOR_ID>
  | DoneActorEvent<TrackedKeys, typeof TRACK_ACTOR_ID>
  /** The ticket's graph ends on `merge`, and its commits are on its merge target. */
  | { type: 'ticket.landed'; ticket: TicketId }

/**
 * Takes one feature through the project's upstream steps, then delivers its tickets, each in its own
 * child machine, in dependency order (ADR-0005, ADR-0007).
 */
export function createFeatureMachine(pipeline: Pipeline, options: MachineOptions = {}) {
  const shared = stepImplementations(pipeline, options)
  const graph = upstreamGraph(pipeline)
  const downstream = downstreamGraph(pipeline)
  const downstreamRoute: Route = {
    pass: (target) => (target === DONE ? 'done' : target),
    fail: (target) => (target === DONE ? 'done' : target),
    resume: (target) => target,
    blocked: PARKED,
  }
  const upstreamTarget = (target: string) => (target === DELIVER ? TRACKING : target === DONE ? 'done' : target)
  const route: Route = {
    pass: upstreamTarget,
    fail: upstreamTarget,
    resume: (target) => target,
    blocked: PARKED,
  }
  const delivers = deliversTickets(pipeline)

  const types: MachineTypes<FeatureContext, FeatureInput, FeatureEvent> = {}
  const machine = setup({
    types,
    actors: {
      ...shared.actors,
      ticket: createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery), ...options }),
      track: fromPromise<TrackedKeys, TicketRef[]>(async ({ input }) => (await options.tracks?.track(input)) ?? {}),
    },
    guards: {
      ...shared.guards,
      ...laneImplementations.guards,
      ...failureBudgetImplementations.guards,
      allTicketsDone: ({ context }) =>
        context.done.length === context.tickets.length &&
        context.tickets.every((t) => !ticketLands(context.pipeline.delivery, t) || context.landed.includes(t.id)),
      held: ({ context }) => context.held !== undefined,
      notHeld: ({ context }) => context.held === undefined,
    },
    actions: {
      ...shared.actions,
      ...laneImplementations.actions,
      ...failureBudgetImplementations.actions,
      recordTickets: assign({
        tickets: ({ context }) => validTickets(pipeline, stepStateOf(context, TICKETS_STEP).last?.tickets),
      }),
      recordKeys: assign({
        tickets: ({ context, event }) => {
          assertEvent(event, `xstate.done.actor.${TRACK_ACTOR_ID}`)
          const keys: TrackedKeys = event.output
          return context.tickets.map((t) => ({ ...t, trackerKey: t.trackerKey ?? keys[t.id] }))
        },
      }),
      parkTracking: assign({
        resume: TRACKING,
        steps: ({ context, event }) => {
          assertEvent(event, `xstate.error.actor.${TRACK_ACTOR_ID}`)
          return withStepState(context, { step: TRACKING, error: messageOf(event.error) })
        },
      }),
      recordCompletion: assign(({ context, event }, params: { step: StepId }) => {
        assertEvent(event, 'step.completed')
        return {
          steps: withStepState(context, { step: params.step, last: event.outcome, feedback: undefined }),
          history: withAttempt(context, { step: params.step, outcome: event.outcome }),
        }
      }),
      markDone: assign(({ context, event }) => {
        if (!isTicketDone(event)) {
          throw new Error(`expected a ticket's done event, got ${event.type}`)
        }
        const { ticket, merged } = event.output
        return {
          done: [...context.done, ticket],
          merged: merged ? [...context.merged, ticket] : context.merged,
        }
      }),
      markLanded: assign(({ context, event }) => {
        assertEvent(event, 'ticket.landed')
        return { landed: [...context.landed, event.ticket] }
      }),
      hold: assign(({ event }) => {
        assertEvent(event, 'block')
        return { held: { reason: event.reason, tickets: event.parked ?? [] } }
      }),
      release: assign({ held: undefined }),
      startReadyTickets: enqueueActions(({ context, enqueue }) => {
        if (context.held !== undefined) {
          return
        }
        const lands = (t: DeliveredTicket) => ticketLands(context.pipeline.delivery, t)
        // A ticket whose graph ends on `merge` is delivered once its commits are on the feature's branch: a dependent cut
        // from the branch before that would lack them (ADR-0041).
        const delivered = (id: TicketId) => {
          const dep = context.tickets.find((t) => t.id === id)
          return context.done.includes(id) && (dep === undefined || !lands(dep) || context.landed.includes(id))
        }
        const ready = context.tickets.filter((t) => !context.started.includes(t.id) && t.dependsOn.every(delivered))
        const unmerged = (t: TicketRef) => t.dependsOn.filter((dep) => !context.merged.includes(dep))
        // A ticket stacks on one unmerged ticket at most, and one that lands on none: it would carry the
        // unreviewed commits of the ticket into the feature's branch (ADR-0041).
        const stackedTooMuch = (t: DeliveredTicket) => unmerged(t).length > (lands(t) ? 0 : 1)
        const stuck = ready.filter(stackedTooMuch)
        const starting = ready.filter((t) => !stackedTooMuch(t))
        for (const t of starting) {
          const [stackOn] = unmerged(t)
          enqueue.spawnChild('ticket', {
            id: ticketActorId(t.id),
            input: {
              feature: context.feature,
              ticket: t.id,
              graph: t.graph,
              pipeline: context.pipeline,
              naming: context.naming,
              ...(stackOn !== undefined && { stackOn }),
              ...(context.slug !== undefined && { slug: context.slug }),
              ...(t.trackerKey !== undefined && { trackerKey: t.trackerKey }),
              ...(context.trackerKey !== undefined && { featureTrackerKey: context.trackerKey }),
              featureDecisions: context.decisions,
            },
          })
        }
        enqueue.assign({
          started: [...context.started, ...starting.map((t) => t.id)],
          ...(stuck.length > 0 && {
            error: stuck
              .map((t) =>
                lands(t)
                  ? `ticket ${t.id} ends on merge, so it cannot depend on ${unmerged(t).join(', ')}, done but not merged`
                  : `ticket ${t.id} depends on ${unmerged(t).join(', ')}, done but not merged: a ticket can stack on one unmerged ticket only`,
              )
              .join('\n'),
          }),
        })
      }),
      forwardToTicket: sendTo(
        ({ event }) => {
          assertEvent(event, 'ticket')
          return ticketActorId(event.ticket)
        },
        ({ event }) => {
          assertEvent(event, 'ticket')
          return event.event
        },
      ),
    },
  })
  return machine.createMachine({
    id: FEATURE_ACTOR_ID,
    initial: graph.start,
    context: ({ input }: { input: FeatureInput }) => ({
      ...input,
      steps: {},
      allowed: [],
      decisions: [],
      history: [],
      tickets: [],
      started: [],
      done: [],
      merged: [],
      landed: [],
      failureCounts: {},
      exhausted: [],
    }),
    states: {
      ...graphStates({
        graph,
        at: `#${FEATURE_ACTOR_ID}`,
        parkedAt: PARKED,
        route,
        ...(delivers && {
          recording: { step: TICKETS_STEP, rerunClass: INVALID_TICKETS, onPass: 'recordTickets' },
        }),
      }),
      ...(delivers && {
        ...graphStates({
          graph: downstream,
          at: `#${FEATURE_ACTOR_ID}`,
          parkedAt: PARKED,
          route: downstreamRoute,
        }),
        [TRACKING]: {
          invoke: {
            id: TRACK_ACTOR_ID,
            src: 'track',
            input: ({ context }: { context: FeatureContext }) => context.tickets,
            onDone: { target: 'delivering', actions: 'recordKeys' },
            onError: { target: PARKED, actions: 'parkTracking' },
          },
        },
        delivering: {
          entry: 'startReadyTickets',
          on: {
            block: { guard: 'notHeld', actions: 'hold' },
            retry: { guard: 'held', actions: ['release', 'startReadyTickets'] },
            ticket: { actions: 'forwardToTicket' },
            'xstate.done.actor.*': { actions: ['markDone', 'startReadyTickets'] },
            'ticket.landed': { actions: ['markLanded', 'startReadyTickets'] },
          },
          always: { guard: 'allTicketsDone', target: downstream.start },
        },
      }),
      [BLOCK]: parkedNode([...topSteps(graph), ...(delivers ? [...topSteps(downstream), TRACKING] : [])], {
        before: [{ type: 'refillFailures', params: {} }],
        parallels: { ...parallelLeaves(graph), ...(delivers && parallelLeaves(downstream)) },
      }),
      done: { type: 'final' },
    },
  })
}

export const TRACKING = StepId.parse('tracking')

const TRACK_ACTOR_ID = 'track'

/** The id the feature's actor runs under. */
export const FEATURE_ACTOR_ID = 'feature'

const isTicketDone = (event: FeatureEvent): event is TicketDone =>
  event.type.startsWith(`xstate.done.actor.${TICKET_ACTOR_PREFIX}`)

const PARKED = `#${FEATURE_ACTOR_ID}.${BLOCK}`

export const TICKET_ACTOR_PREFIX = 'ticket-'

export const ticketActorId = (ticket: TicketId) => `${TICKET_ACTOR_PREFIX}${ticket}`
