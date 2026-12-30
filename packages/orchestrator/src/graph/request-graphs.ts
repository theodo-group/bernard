import { StepId } from '@bernard/contracts/ids'
import { endingOf } from '@bernard/contracts/pipeline/ending'
import { deliveryGraphs, type Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { BLOCK, type DeliveryStep, DONE, edgesOf, isParallel } from '@bernard/contracts/step/step'
import type { RequestGraph } from '#orchestrator/step/step.ts'

function successors(step: DeliveryStep): StepId[] {
  const targets = edgesOf(step)
    .map(({ target }) => target)
    .filter((target): target is StepId => target !== DONE && target !== BLOCK)
  return isParallel(step) ? [...step.parallel.map((lane) => StepId.parse(lane)), ...targets] : targets
}

export function graphsOfRequest(pipeline: Pipeline): RequestGraph[] {
  return Object.entries(deliveryGraphs(pipeline.delivery)).map(([name, graph]) => {
    const order: StepId[] = []
    const queue = [graph.start]
    while (queue.length > 0) {
      const id = queue.shift()
      const step = id === undefined ? undefined : graph.steps[id]
      if (id === undefined || step === undefined || order.includes(id)) {
        continue
      }
      order.push(id)
      queue.push(...successors(step))
    }
    return {
      name,
      ...(graph.description !== undefined && { description: graph.description }),
      steps: order.map((id) => {
        const scope = pipeline.scopes[id]?.write
        return { id, ...(scope !== undefined && { scope }) }
      }),
      ending: endingOf(graph),
    }
  })
}
