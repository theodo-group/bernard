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
