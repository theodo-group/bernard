import { AgentFrontmatterSchema, type NeutralTool } from '#contracts/frontmatter.ts'
import type { ModelTier } from '#contracts/step/step.ts'
import { type Prompt, toPrompt } from './prompt.ts'

/** A subagent a skill launches, as `defineAgent` builds it. A run records its name only. */
export interface Subagent {
  readonly name: string
  readonly description: string
  readonly tools?: readonly NeutralTool[]
  readonly model?: ModelTier
  readonly prompt: Prompt
  toJSON(): string
}

/**
 * Declares a subagent: its kebab-case `name`, the `description` the launching session reads to call it, the neutral
 * `tools` it may use, the `model` tier it runs on, and its `prompt`.
 */
export function defineAgent(agent: {
  name: string
  description: string
  tools?: NeutralTool[]
  model?: ModelTier
  prompt: Prompt | string
}): Subagent {
  const { name, description, tools, model } = AgentFrontmatterSchema.parse({
    name: agent.name,
    description: agent.description,
    tools: agent.tools,
    model: agent.model,
  })
  return {
    name,
    description,
    ...(tools === undefined ? {} : { tools }),
    ...(model === undefined ? {} : { model }),
    prompt: toPrompt(agent.prompt),
    toJSON: () => name,
  }
}
