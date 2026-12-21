import { isHandoff } from '@bernard/contracts/answer'
import type { FactoryConfig } from '@bernard/contracts/config'
import { SkillName } from '@bernard/contracts/ids'
import { deliveryGraphs, upstreamGraph, withSegments } from '@bernard/contracts/pipeline'
import { handoffOf, isCall, isCommand, isGate, isInteractive, isParallel } from '@bernard/contracts/step'
import { modelMissing } from '@bernard/contracts/tier-checks'
import type { RenderedSkill, RenderOutput } from '@bernard/render/render'
import { ConfigError } from './config.ts'

type Skills = Map<string, RenderedSkill>

export function assertModelsMapped(output: RenderOutput, config: FactoryConfig): void {
  const unmapped = output.agents.flatMap(({ name, frontmatter }) => {
    const missing = frontmatter.model === undefined ? undefined : modelMissing(config, frontmatter.model)
    return missing === undefined ? [] : [`agents.${name}.model: "${frontmatter.model}" has no model in ${missing}`]
  })
  if (unmapped.length > 0) {
    throw new ConfigError(unmapped.join('\n'))
  }
}

export function assertUpstreamSkills(config: FactoryConfig, skills: Skills): void {
  for (const [name, pipeline] of Object.entries(config.pipelines)) {
    for (const [id, step] of Object.entries(upstreamGraph(withSegments(pipeline, config.segments)).steps)) {
      assertUpstreamStepSkill(step, { id, name, skills })
    }
  }
}

function assertUpstreamStepSkill(
  step: ReturnType<typeof upstreamGraph>['steps'][string],
  { id, name, skills }: { id: string; name: string; skills: Skills },
): void {
  if (
    isCommand(step) ||
    isGate(step) ||
    isParallel(step) ||
    isCall(step) ||
    (isInteractive(step) && step.skill === undefined)
  ) {
    return
  }
  const skill = step.skill ?? SkillName.parse(id)
  if (!skills.has(skill)) {
    throw new ConfigError(
      `upstream step "${id}" of the pipeline "${name}" runs the skill "${skill}", which neither the core nor .factory/ has`,
    )
  }
}

export function checkDeliverySteps(config: FactoryConfig, skills: Skills): Set<string> {
  const undeclared = new Set<string>()
  const pipelines = Object.values(config.pipelines).map((definition) => withSegments(definition, config.segments))
  const deliverySteps = pipelines.flatMap((pipeline) =>
    Object.values(deliveryGraphs(pipeline.delivery)).flatMap((graph) => Object.entries(graph.steps)),
  )
  for (const [name, step] of deliverySteps) {
    if (isGate(step) || isCommand(step) || isParallel(step)) {
      continue
    }
    const skill = step.skill ?? SkillName.parse(name)
    const handoff = handoffOf(name, step)
    if (!isHandoff(handoff, config.handoffs)) {
      undeclared.add(
        `step \`${name}\` answers with the default \`{ summary }\`: no handoff is named \`${handoff}\`, and the next steps get only prose`,
      )
    }
    const rendered = skills.get(skill)
    if (rendered === undefined) {
      throw new ConfigError(
        `delivery step "${name}" runs the skill "${skill}", which neither the core nor .factory/ has`,
      )
    }
    // Only the orchestrator starts a step: a skill the model can invoke lets one step chain into another (ADR-0005).
    if (rendered.frontmatter['disable-model-invocation'] !== true) {
      throw new ConfigError(
        `delivery step "${name}" runs the skill "${skill}", which the model can invoke: set disable-model-invocation: true`,
      )
    }
  }
  return undeclared
}
