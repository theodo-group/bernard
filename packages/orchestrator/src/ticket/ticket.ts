import type { TicketActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { TicketId } from '@bernard/contracts/ids'
import { landsCode } from '@bernard/contracts/pipeline/ending'
import type { DeliveryGraph } from '@bernard/contracts/pipeline/graph'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { DONE } from '@bernard/contracts/step/step'
import { assign, not, setup, stateIn } from 'xstate'
import { type FailureBudgetContext, failureBudgetImplementations } from '#orchestrator/failure/budget.ts'
import { graphNode } from '#orchestrator/graph/graph-node.ts'
import { type LanesContext, laneImplementations } from '#orchestrator/graph/lane-implementations.ts'
import type { MachineTypes } from '#orchestrator/graph/machine-types.ts'
import type { Decision, HumanEvent } from '#orchestrator/status/answer.ts'
import { type MachineOptions, stepImplementations } from '#orchestrator/step/implementations.ts'

const TICKET_MACHINE_ID = 'ticket'

export interface TicketContext extends FailureBudgetContext, LanesContext {
  actorId: TicketActorId
  graph: string
  /** Set when the team merged the ticket's pull request at a gate. A ticket whose graph ends on `merge` needs none (IDR steps-and-endings). */
  merged?: true | undefined
}

export interface TicketOutput {
  ticket: TicketId
  merged: boolean
}

export interface TicketInput {
  actorId: TicketActorId
  graph: string
  pipeline: Pipeline
  naming: BranchNaming
  stackOn?: TicketId
  slug?: string
  /** The tracker issue the ticket follows. */
  trackerKey?: string
  /** The tracker issue the ticket's feature started from. */
  featureTrackerKey?: string
  featureDecisions?: Decision[]
}

/**
 * Delivers one ticket through one of the project's graphs of steps, from its start to `DONE` (ADR-0007,
 * ADR-0008, ADR-0015): each step leaves through `onPass`, a failed result through `onFail` while the
 * step has failures left, then through `onExhausted`.
 */
export function createTicketMachine(
  pipeline: Pipeline,
  { graphs, ...options }: MachineOptions & { graphs: Record<string, DeliveryGraph> },
) {
  const merging = new Set(
    Object.entries(graphs)
      .filter(([, graph]) => landsCode(graph))
      .map(([name]) => name),
  )
  const shared = stepImplementations(pipeline, options)
  const types: MachineTypes<TicketContext, TicketInput, HumanEvent, TicketOutput> = {}
  const machine = setup({
    types,
    actors: shared.actors,
    guards: {
      ...shared.guards,
      ...laneImplementations.guards,
      ...failureBudgetImplementations.guards,
      onGraph: ({ context }, params: { graph: string }) => context.graph === params.graph,
    },
    actions: {
      ...shared.actions,
      ...laneImplementations.actions,
      ...failureBudgetImplementations.actions,
      recordMerge: assign({ merged: true as const }),
      startAfresh: assign({
        failureCounts: {},
        exhausted: [],
        steps: {},
        allowed: [],
        failures: undefined,
        blocked: undefined,
        resume: undefined,
        resuming: undefined,
        merged: undefined,
      }),
    },
  })
  return machine.createMachine({
    id: TICKET_MACHINE_ID,
    initial: ROUTE,
    output: ({ context }) => ({
      ticket: context.actorId.ticket,
      merged: context.merged === true || merging.has(context.graph),
    }),
    context: ({ input }: { input: TicketInput }) => ({
      ...input,
      steps: {},
      allowed: [],
      decisions: [],
      history: [],
      failureCounts: {},
      exhausted: [],
    }),
    on: {
      fresh: {
        guard: not(stateIn(`#${TICKET_MACHINE_ID}.${DONE}`)),
        target: `#${TICKET_MACHINE_ID}.${ROUTE}`,
        reenter: true,
        actions: 'startAfresh',
        description: 'fresh',
      },
    },
    states: {
      [ROUTE]: {
        always: Object.keys(graphs).map((graph) => ({ guard: { type: 'onGraph', params: { graph } }, target: graph })),
      },
      ...Object.fromEntries(
        Object.entries(graphs).map(([name, graph]) => [
          name,
          graphNode(graph, { at: `#${TICKET_MACHINE_ID}.${name}` }),
        ]),
      ),
      [DONE]: { type: 'final' },
    },
  })
}

export function graphState(ticket: ReturnType<typeof createTicketMachine>, graph: string) {
  const state = ticket.root.states[graph]
  if (!state) {
    throw new Error(`the ticket machine has no ${graph} graph`)
  }
  return state
}

// Upper case, as no graph's name is: the state a ticket starts in, which enters the graph the ticket names.
const ROUTE = 'ROUTE'
