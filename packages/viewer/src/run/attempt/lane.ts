import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneSteps } from '@bernard/contracts/pipeline/graph'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { isParallel } from '@bernard/contracts/step/step'
import { type Attempt, featureGraphs, graphOf, type RunView } from '#viewer/src/run/derive.ts'

function graphOfAttempt(view: RunView, attempt: Attempt): DeliveryGraph | undefined {
  const pipeline = view.start?.pipeline
  if (pipeline === undefined) {
    return undefined
  }
  if (attempt.ticket === undefined) {
    return Object.values(featureGraphs(pipeline)).find(({ steps }) => attempt.step in steps)
  }
  const ticket = view.tickets.find(({ id }) => id === attempt.ticket)
  const name = ticket && graphOf(pipeline.delivery, ticket)
  return name === undefined ? undefined : deliveryGraphs(pipeline.delivery)[name]
}

export function laneNameOf(view: RunView, attempt: Attempt): string {
  const graph = graphOfAttempt(view, attempt)
  const parallel = attempt.laneOf === undefined ? undefined : graph?.steps[attempt.laneOf]
  if (graph === undefined || parallel === undefined || !isParallel(parallel)) {
    return attempt.step
  }
  const lane = parallel.parallel.find((one) =>
    laneSteps(graph, StepId.parse(one)).some((step) => step === attempt.step),
  )
  return lane ?? attempt.step
}
