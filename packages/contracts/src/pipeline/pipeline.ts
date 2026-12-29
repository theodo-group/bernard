import { z } from 'zod'
import { coreReviewers } from '#contracts/core/agents/review.ts'
import { applyReview } from '#contracts/core/prompts/apply-review.ts'
import { codeReview } from '#contracts/core/prompts/code-review.ts'
import { implement } from '#contracts/core/prompts/implement.ts'
import { tickets } from '#contracts/core/prompts/tickets.ts'
import { validate } from '#contracts/core/prompts/validate.ts'
import { Duration } from '#contracts/duration.ts'
import { BranchName, DeclaredStepId, KebabCase, StepId, type TicketId } from '#contracts/ids.ts'
import { listed, type Problem } from '#contracts/problem.ts'
import {
  DELIVER,
  DONE,
  GatePolicy,
  type GraphStep,
  GraphStepSchema,
  TICKETS_STEP,
  type UpstreamStep,
  UpstreamStepSchema,
} from '#contracts/step/step.ts'
import { agent } from '#contracts/step/step-input.ts'
import { SYNC, withDefaultSegments } from './default-segments.ts'
import { landsCode, MERGE, READY_FOR_REVIEW, reportStepOf } from './ending.ts'
import type { DeliveryGraph } from './graph.ts'
import { declaredGraphsCheck } from './graph.ts'
import { graphsProblems, segmentsProblems } from './graph-problems.ts'
import { laneScopeProblems } from './lane-problems.ts'
import { type Segments, SegmentsSchema } from './segment.ts'
import { expandGraph, expandSteps } from './segment-call.ts'
import {
  downstreamGraphProblems,
  stepNamespaceProblems,
  ticketsProblems,
  upstreamGraphProblems,
} from './upstream-problems.ts'

const StepScope = z.strictObject({ write: z.array(z.string().min(1)).min(1) })

export const DEFAULT_UPSTREAM = {
  start: 'tickets',
  steps: { tickets: agent(tickets(), { onPass: DELIVER }) },
} as const

export const DEFAULT_GRAPH = {
  start: 'implement',
  steps: {
    implement: agent(implement(), { onPass: 'validate' }),
    validate: agent(validate(), { onPass: 'code-review', onFail: 'implement' }),
    'code-review': agent(codeReview(), {
      subagents: coreReviewers,
      onPass: MERGE,
      onFail: 'apply-review',
      onExhausted: MERGE,
    }),
    'apply-review': agent(applyReview(), { onPass: 'code-review' }),
    [MERGE]: { segment: MERGE, exits: { merged: DONE } },
  },
} as const

export const DEFAULT_DOWNSTREAM = {
  start: SYNC,
  steps: {
    [SYNC]: { segment: SYNC, exits: { synced: READY_FOR_REVIEW } },
    [READY_FOR_REVIEW]: { segment: READY_FOR_REVIEW, exits: { ready: DONE } },
  },
} as const

const DEFAULT_GRAPH_NAME = 'ticket'

const GraphSchema = z.strictObject({
  description: z.string().min(1).optional(),
  start: DeclaredStepId.prefault(DEFAULT_GRAPH.start),
  steps: z.record(KebabCase, GraphStepSchema).prefault(() => DEFAULT_GRAPH.steps),
  maxFailures: z.int().min(0).default(2),
})
export type DeclaredGraph = z.output<typeof GraphSchema>

const UpstreamSchema = z.strictObject({
  description: z.string().min(1).optional(),
  start: DeclaredStepId,
  steps: z.record(KebabCase, UpstreamStepSchema),
  maxFailures: z.int().min(0).default(2),
})
export type DeclaredUpstream = z.output<typeof UpstreamSchema>

const DownstreamSchema = z.strictObject({
  description: z.string().min(1).optional(),
  start: DeclaredStepId,
  steps: z.record(KebabCase, GraphStepSchema),
  maxFailures: z.int().min(0).default(2),
})
export type DeclaredDownstream = z.output<typeof DownstreamSchema>

export type DeclaredSteps = {
  description?: string | undefined
  start: StepId
  steps: Record<string, GraphStep | UpstreamStep>
  maxFailures: number
}

const GraphsSchema = z
  .record(KebabCase, GraphSchema)
  .refine((graphs) => Object.keys(graphs).length > 0, { message: 'declare at least one graph' })

const PullRequestsSchema = z.enum(['per-feature', 'per-ticket']).prefault('per-feature')

const DescribedGraphsSchema = GraphsSchema.superRefine((graphs, ctx) => {
  if (Object.keys(graphs).length < 2) {
    return
  }
  for (const [name, graph] of Object.entries(graphs)) {
    if (graph.description === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `the graph "${name}" needs a description: with several graphs, the tickets step routes on it`,
        path: [name, 'description'],
      })
    }
  }
})

const DEFAULT_GRAPHS = () => ({ [DEFAULT_GRAPH_NAME]: {} })

const DeliveryDefinitionFields = z.strictObject({
  pullRequests: PullRequestsSchema,
  graphs: DescribedGraphsSchema.prefault(DEFAULT_GRAPHS),
})

const DeliveryDefinitionSchema = z
  .custom<z.input<typeof DeliveryDefinitionFields>>()
  .superRefine(declaredGraphsCheck)
  .pipe(DeliveryDefinitionFields)

const PipelineFields = {
  feature: z.enum(['required', 'generated']).default('required'),
  baseBranch: BranchName.prefault('main'),
  upstream: UpstreamSchema.prefault(() => DEFAULT_UPSTREAM),
  downstream: DownstreamSchema.prefault(() => DEFAULT_DOWNSTREAM),
  decisions: GatePolicy.default('block'),
  scopes: z
    .record(
      z.string().refine((key) => StepId.safeParse(key).success, 'kebab-case'),
      StepScope,
    )
    .default({}),
  maxCrashes: z.int().min(0).default(2),
  maxSilence: Duration.prefault('15m'),
  commandTimeout: Duration.prefault('10m'),
}

export const deliversTickets = (pipeline: { upstream: Pick<DeclaredSteps, 'steps'> }): boolean =>
  Object.hasOwn(pipeline.upstream.steps, TICKETS_STEP)

const upstreamRefinement = (pipeline: { upstream: DeclaredUpstream }, ctx: z.RefinementCtx) => {
  for (const problem of ticketsProblems(pipeline.upstream, deliversTickets(pipeline))) {
    ctx.addIssue({ code: 'custom', ...problem })
  }
}

export const PipelineDefinitionSchema = z
  .strictObject({ ...PipelineFields, delivery: DeliveryDefinitionSchema.prefault({}) })
  .superRefine(upstreamRefinement)
export type PipelineDefinition = z.output<typeof PipelineDefinitionSchema>

export const PipelinesSchema = z
  .record(KebabCase, PipelineDefinitionSchema)
  .refine((pipelines) => Object.keys(pipelines).length > 0, { message: 'declare at least one pipeline' })

const crossProblems = (pipeline: {
  upstream: DeclaredUpstream
  downstream: DeclaredDownstream
  scopes: Pipeline['scopes']
  delivery: Pick<Pipeline['delivery'], 'segments' | 'graphs'>
}): Problem[] => [
  ...stepNamespaceProblems(pipeline),
  ...laneScopeProblems({
    delivery: pipeline.delivery,
    upstream: pipeline.upstream,
    downstream: pipeline.downstream,
    scopes: pipeline.scopes,
  }),
]

const deliveryProblems = (delivery: { segments: Segments; graphs: Record<string, DeclaredGraph> }): Problem[] => [
  ...segmentsProblems(delivery.segments),
  ...graphsProblems(delivery),
]

const DeliveryFields = z
  .strictObject({
    segments: SegmentsSchema.transform(withDefaultSegments),
    pullRequests: PullRequestsSchema,
    graphs: GraphsSchema.prefault(DEFAULT_GRAPHS),
  })
  .superRefine((delivery, ctx) => {
    for (const problem of deliveryProblems(delivery)) {
      ctx.addIssue({ code: 'custom', ...problem })
    }
  })

export const PipelineSchema = z
  .strictObject({
    ...PipelineFields,
    delivery: z
      .custom<z.input<typeof DeliveryFields>>()
      .superRefine(declaredGraphsCheck)
      .pipe(DeliveryFields)
      .prefault({}),
  })
  .superRefine(upstreamRefinement)
  .superRefine((pipeline, ctx) => {
    const problems = [
      ...upstreamGraphProblems(pipeline.upstream, pipeline.delivery.segments),
      ...downstreamGraphProblems(pipeline.downstream, pipeline.delivery.segments),
    ]
    if (problems.length === 0 && deliveryProblems(pipeline.delivery).length === 0) {
      problems.push(...crossProblems(pipeline))
    }
    for (const problem of problems) {
      ctx.addIssue({ code: 'custom', ...problem })
    }
  })
export type Pipeline = z.output<typeof PipelineSchema>

export const DEFAULT_PIPELINE_NAME = 'default'

export function withSegments(definition: PipelineDefinition, segments: Segments): Pipeline {
  return { ...definition, delivery: { ...definition.delivery, segments: withDefaultSegments(segments) } }
}

export function pipelineProblems(definition: PipelineDefinition, segments: Segments): Problem[] {
  const all = withDefaultSegments(segments)
  const delivery = { segments: all, graphs: definition.delivery.graphs }
  const problems = [
    ...upstreamGraphProblems(definition.upstream, all),
    ...downstreamGraphProblems(definition.downstream, all),
    ...graphsProblems(delivery).map((problem) => ({ ...problem, path: ['delivery', ...problem.path] })),
  ]
  return problems.length > 0 ? problems : crossProblems({ ...definition, delivery })
}

export function upstreamGraph(pipeline: {
  upstream: DeclaredUpstream
  delivery: Pick<Pipeline['delivery'], 'segments'>
}): DeliveryGraph {
  return expandSteps(pipeline.delivery.segments, pipeline.upstream)
}

export function downstreamGraph(pipeline: {
  downstream: DeclaredDownstream
  delivery: Pick<Pipeline['delivery'], 'segments'>
}): DeliveryGraph {
  return expandSteps(pipeline.delivery.segments, pipeline.downstream)
}

export function ticketGraph(
  delivery: Pipeline['delivery'],
  ticket: { id: TicketId; graph?: string | undefined },
): string {
  const names = Object.keys(delivery.graphs)
  const declared = listed('declared graphs', names)
  if (ticket.graph === undefined) {
    if (names.length === 1 && names[0] !== undefined) {
      return names[0]
    }
    throw new Error(`ticket ${ticket.id} names no graph, and there are several: ${declared}`)
  }
  if (!Object.hasOwn(delivery.graphs, ticket.graph)) {
    throw new Error(`ticket ${ticket.id} names the graph "${ticket.graph}", which is not declared: ${declared}`)
  }
  return ticket.graph
}

export function ticketLands(
  delivery: Pipeline['delivery'],
  ticket: { id: TicketId; graph?: string | undefined },
): boolean {
  return landsCode(expandGraph(delivery, ticketGraph(delivery, ticket)))
}

export function ticketReportStep(
  delivery: Pipeline['delivery'],
  ticket: { id: TicketId; graph?: string | undefined },
): StepId | undefined {
  const step = reportStepOf(expandGraph(delivery, ticketGraph(delivery, ticket)))
  return step === undefined ? undefined : StepId.parse(step)
}

export function deliveryGraphs(
  delivery: Pick<Pipeline['delivery'], 'segments' | 'graphs'>,
): Record<string, DeliveryGraph> {
  return Object.fromEntries(Object.keys(delivery.graphs).map((name) => [name, expandGraph(delivery, name)]))
}
