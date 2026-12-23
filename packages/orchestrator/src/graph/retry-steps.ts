import { StepId } from '@bernard/contracts/ids'
import { type DeliveryGraph, laneStepsOf } from '@bernard/contracts/pipeline/graph'
import { isGate } from '@bernard/contracts/step/step'

export function retrySteps(graph: DeliveryGraph, inLane = laneStepsOf(graph)): StepId[] {
  return Object.entries(graph.steps)
    .filter(([name, step]) => !isGate(step) && !inLane.has(StepId.parse(name)))
    .map(([name]) => StepId.parse(name))
}
