import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneSteps } from '@bernard/contracts/pipeline/graph'
import { failureRoutes, isGate, isParallel } from '@bernard/contracts/step/step'

export interface FailureRouter {
  steps: StepId[]
  routes: Record<string, StepId>
}

export function routersTo(graph: DeliveryGraph, target: StepId): FailureRouter[] {
  return Object.entries(graph.steps).flatMap(([name, step]) => {
    const routes = failureRoutes(StepId.parse(name), step)
    if (isGate(step) || !Object.values(routes).includes(target)) {
      return []
    }
    if (!isParallel(step)) {
      return [{ steps: [StepId.parse(name)], routes }]
    }
    // Warning: a parallel step routes a failed lane by the lane's name, not by the failure class.
    return step.parallel.flatMap((lane) => {
      const route = routes[lane] ?? routes.default
      return route === undefined ? [] : [{ steps: laneSteps(graph, StepId.parse(lane)), routes: { default: route } }]
    })
  })
}
