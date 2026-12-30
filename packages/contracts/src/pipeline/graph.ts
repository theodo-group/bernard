import type { z } from 'zod'
import { StepId } from '#contracts/ids.ts'
import { type DeliveryStep, isParallel } from '#contracts/step/step.ts'

export interface DeliveryGraph {
  description?: string | undefined
  start: StepId
  steps: Record<string, DeliveryStep>
  maxFailures: number
  origins?: Record<string, { call: string; segment: string }>
}

/** The steps from `start` along `onPass`, until a terminal or a step already seen, then the steps off that path. */
export function passPath({ start, steps }: { start: string; steps: Record<string, { onPass?: string | undefined }> }): {
  path: string[]
  rest: string[]
} {
  const path: string[] = []
  for (let name: string | undefined = start; name !== undefined && name in steps && !path.includes(name); ) {
    path.push(name)
    name = steps[name]?.onPass
  }
  return { path, rest: Object.keys(steps).filter((name) => !path.includes(name)) }
}

export function lanesOf({ steps }: Pick<DeliveryGraph, 'steps'>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(steps).flatMap(([name, step]) => (isParallel(step) ? [[name, step.parallel]] : [])),
  )
}

/** The steps a lane runs: the lane itself, or the steps of the segment call it was expanded from. */
export function laneSteps(graph: Pick<DeliveryGraph, 'steps' | 'origins'>, lane: StepId): StepId[] {
  const call = graph.origins?.[lane]?.call
  return call === undefined
    ? [lane]
    : Object.keys(graph.steps)
        .filter((name) => graph.origins?.[name]?.call === call)
        .map((name) => StepId.parse(name))
}

export function laneStepsOf(graph: Pick<DeliveryGraph, 'steps' | 'origins'>): Set<StepId> {
  return new Set(
    Object.values(graph.steps)
      .filter(isParallel)
      .flatMap((step) => step.parallel.flatMap((lane) => laneSteps(graph, StepId.parse(lane)))),
  )
}

const PER_TICKET_WITHOUT_GRAPHS =
  'a "per-ticket" pipeline declares its ticket graphs: the default graph ends on "merge", which would land on the base branch with no human review'

const PER_TICKET_WITHOUT_STEPS =
  'a "per-ticket" graph declares its steps: the default steps end on "merge", which would land on the base branch with no human review'

// Warning: the check reads the declared input, before the default graph fills `graphs`, and stops the checks that
// would read the delivery.
export const declaredGraphsCheck = (input: unknown, ctx: z.RefinementCtx) => {
  const declared: { pullRequests?: unknown; graphs?: unknown } =
    typeof input === 'object' && input !== null ? input : {}
  if (declared.pullRequests !== 'per-ticket') {
    return
  }
  if (declared.graphs === undefined) {
    ctx.addIssue({ code: 'custom', message: PER_TICKET_WITHOUT_GRAPHS, path: ['graphs'], continue: false })
    return
  }
  if (typeof declared.graphs !== 'object' || declared.graphs === null) {
    return
  }
  for (const [name, graph] of Object.entries(declared.graphs)) {
    if (typeof graph === 'object' && graph !== null && !('steps' in graph)) {
      ctx.addIssue({
        code: 'custom',
        message: PER_TICKET_WITHOUT_STEPS,
        path: ['graphs', name, 'steps'],
        continue: false,
      })
    }
  }
}
