import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneSteps } from '@bernard/contracts/pipeline/graph'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { isParallel, TICKETS_STEP } from '@bernard/contracts/step/step'
import { type Attempt, featureGraphs, graphOf, type RunView } from '#viewer/src/run/derive.ts'

export function inputHandoffs(view: RunView, attempt: Attempt): Attempt[] {
  const earlier = view.attempts.slice(0, view.attempts.indexOf(attempt))
  const before = earlier.filter((one) => one.ticket === attempt.ticket)
  if (attempt.failures?.length) {
    return attempt.failures
      .map(({ step }) => before.findLast((one) => one.step === step.id && one.attempt === step.attempt))
      .filter((one) => one !== undefined)
      .filter(hasHandoff)
  }
  const laneIn = (one: Attempt) => laneOfAttempt(view, one)
  const isSibling = (one: Attempt) =>
    one.laneOf !== undefined && one.laneOf === attempt.laneOf && laneIn(one) !== laneIn(attempt)
  const handed = before.filter((one) => hasHandoff(one) && endedBefore(one, attempt) && !isSibling(one))
  const last = handed.at(-1)
  if (last === undefined) {
    const tickets = earlier.findLast((one) => one.ticket === undefined && one.step === TICKETS_STEP && hasHandoff(one))
    return attempt.ticket === undefined || tickets === undefined ? [] : [tickets]
  }
  if (last.laneOf === undefined || last.laneOf === attempt.laneOf) {
    return [last]
  }
  const lanes = new Map(handed.filter((one) => one.laneOf === last.laneOf).map((one) => [laneIn(one), one]))
  return [...lanes.values()]
}

const hasHandoff = ({ handoff }: Attempt) => handoff !== undefined && Object.keys(handoff).length > 0

const endedBefore = (one: Attempt, attempt: Attempt) => one.endedAt !== undefined && one.endedAt <= attempt.startedAt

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

function laneOfAttempt(view: RunView, attempt: Attempt): string {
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
