import { isHandoff } from '@bernard/contracts/answer'
import type { FactoryConfig } from '@bernard/contracts/config'
import { deliveryGraphs, withSegments } from '@bernard/contracts/pipeline'
import { handoffOf, isCommand, isGate, isParallel } from '@bernard/contracts/step'
import { modelMissing } from '@bernard/contracts/tier-checks'
import type { RenderOutput } from '@bernard/render/render'
import { ConfigError } from './config.ts'

export function assertModelsMapped(output: RenderOutput, config: FactoryConfig): void {
  const unmapped = output.agents.flatMap(({ name, frontmatter }) => {
    const missing = frontmatter.model === undefined ? undefined : modelMissing(config, frontmatter.model)
    return missing === undefined ? [] : [`agents.${name}.model: "${frontmatter.model}" has no model in ${missing}`]
  })
  if (unmapped.length > 0) {
    throw new ConfigError(unmapped.join('\n'))
  }
}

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
