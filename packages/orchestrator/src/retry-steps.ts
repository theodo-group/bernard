import { type DeliveryGraph, laneStepsOf } from '@bernard/contracts/graph'
import { StepId } from '@bernard/contracts/ids'
import { isGate } from '@bernard/contracts/step'

export function retrySteps(graph: DeliveryGraph, inLane = laneStepsOf(graph)): StepId[] {
  return Object.entries(graph.steps)
    .filter(([name, step]) => !isGate(step) && !inLane.has(StepId.parse(name)))
    .map(([name]) => StepId.parse(name))
}
