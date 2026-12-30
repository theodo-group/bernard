import type { FactoryConfig } from '@bernard/contracts/config'
import { deliveryGraphs, downstreamGraph, upstreamGraph, withSegments } from '@bernard/contracts/pipeline/pipeline'
import { isHandoff } from '@bernard/contracts/step/answer'
import { handoffOf, isCommand, isGate, isParallel, TICKETS_STEP } from '@bernard/contracts/step/step'

export function undeclaredHandoffs(config: FactoryConfig): Set<string> {
  const undeclared = new Set<string>()
  const pipelines = Object.values(config.pipelines).map((definition) => withSegments(definition, config.segments))
  const steps = pipelines.flatMap((pipeline) =>
    [upstreamGraph(pipeline), ...Object.values(deliveryGraphs(pipeline.delivery)), downstreamGraph(pipeline)].flatMap(
      (graph) => Object.entries(graph.steps),
    ),
  )
  for (const [name, step] of steps) {
    // Warning: the `tickets` step hands its tickets off in its outcome, and an interactive step runs in a human's harness.
    if (name === TICKETS_STEP || isGate(step) || isCommand(step) || isParallel(step) || 'interactive' in step) {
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
