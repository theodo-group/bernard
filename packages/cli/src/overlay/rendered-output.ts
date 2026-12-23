import type { FactoryConfig } from '@bernard/contracts/config'
import { deliveryGraphs, withSegments } from '@bernard/contracts/pipeline/pipeline'
import { isHandoff } from '@bernard/contracts/step/answer'
import { handoffOf, isCommand, isGate, isParallel } from '@bernard/contracts/step/step'

export function undeclaredHandoffs(config: FactoryConfig): Set<string> {
  const undeclared = new Set<string>()
  const pipelines = Object.values(config.pipelines).map((definition) => withSegments(definition, config.segments))
  const deliverySteps = pipelines.flatMap((pipeline) =>
    Object.values(deliveryGraphs(pipeline.delivery)).flatMap((graph) => Object.entries(graph.steps)),
  )
  for (const [name, step] of deliverySteps) {
    if (isGate(step) || isCommand(step) || isParallel(step)) {
      continue
    }
    const handoff = handoffOf(name, step)
    if (!isHandoff(handoff, config.handoffs)) {
      undeclared.add(
        `step \`${name}\` answers with the default \`{ summary }\`: no handoff is named \`${handoff}\`, and the next steps get only prose`,
      )
    }
  }
  return undeclared
}
