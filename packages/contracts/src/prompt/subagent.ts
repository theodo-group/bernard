import { AgentFrontmatterSchema, type NeutralTool } from '#contracts/frontmatter.ts'
import type { ModelTier } from '#contracts/step.ts'
import { type Prompt, toPrompt } from './prompt.ts'

export interface Subagent {
  readonly name: string
  readonly description: string
  readonly tools?: readonly NeutralTool[]
  readonly model?: ModelTier
  readonly prompt: Prompt
  toJSON(): string
}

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
