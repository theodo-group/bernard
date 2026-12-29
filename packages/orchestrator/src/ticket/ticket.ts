import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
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
import type { DependencyReport } from '#orchestrator/step/step.ts'

const TICKET_MACHINE_ID = 'ticket'

export interface TicketContext extends FailureBudgetContext, LanesContext {
  ticket: TicketId
  graph: string
}

export interface TicketOutput {
  ticket: TicketId
}

export interface TicketInput {
  feature: FeatureName
  ticket: TicketId
  graph: string
  pipeline: Pipeline
  naming: BranchNaming
  /** The tickets it depends on whose graph ends on `report`, each with its report step. */
  reports?: DependencyReport[]
  slug?: string
  /** The tracker issue the ticket follows. */
  trackerKey?: string
  /** The tracker issue the ticket's feature started from. */
  featureTrackerKey?: string
  featureDecisions?: Decision[]
}

/**
 * Delivers one ticket through one of the project's graphs of steps, from its start to `DONE` (ADR-0007,
 * IDR pipeline-graph): each step leaves through `onPass`, a failed result through `onFail` while the
 * step has failures left, then through `onExhausted`.
 */
export function createTicketMachine(
  pipeline: Pipeline,
  { graphs, ...options }: MachineOptions & { graphs: Record<string, DeliveryGraph> },
) {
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
      startAfresh: assign({
        failureCounts: {},
        exhausted: [],
        steps: {},
        allowed: [],
        failures: undefined,
        blocked: undefined,
        resume: undefined,
        resuming: undefined,
      }),
    },
  })
  return machine.createMachine({
    id: TICKET_MACHINE_ID,
    initial: ROUTE,
    output: ({ context }) => ({ ticket: context.ticket }),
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
