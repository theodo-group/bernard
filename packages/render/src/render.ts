import type { FactoryConfig } from '@bernard/contracts/config'
import { type AgentFrontmatter, type SkillFrontmatter, SkillFrontmatterSchema } from '@bernard/contracts/frontmatter'
import type { PromptContext } from '@bernard/contracts/prompt/context'
import { toPrompt } from '@bernard/contracts/prompt/prompt'
import type { Subagent } from '@bernard/contracts/prompt/subagent'
import { z } from 'zod'

export class RenderError extends Error {
  override name = 'RenderError'
}

export interface RenderedSkill {
  name: string
  frontmatter: SkillFrontmatter
  body: string
}

export interface RenderedAgent {
  name: string
  frontmatter: AgentFrontmatter
  body: string
}

export interface RenderOutput {
  skills: RenderedSkill[]
  agents: RenderedAgent[]
}

/** Renders each skill the config declares, and the subagents those skills launch. */
export function renderSkills(config: Pick<FactoryConfig, 'skills'>, ctx: PromptContext): RenderOutput {
  const agents = new Map<string, RenderedAgent>()
  const skills = Object.entries(config.skills).map(([name, skill]): RenderedSkill => {
    for (const subagent of skill.subagents ?? []) {
      addAgent(agents, { subagent, ctx, skill: name })
    }
    return {
      name,
      frontmatter: skillFrontmatter(name, skill),
      body: toPrompt(skill.prompt).text(ctx),
    }
  })
  return { skills, agents: [...agents.values()] }
}

function skillFrontmatter(name: string, skill: FactoryConfig['skills'][string]): SkillFrontmatter {
  const parsed = SkillFrontmatterSchema.safeParse({
    name,
    description: skill.description,
    'disable-model-invocation': skill.disableModelInvocation,
    'argument-hint': skill.argumentHint,
  })
  if (!parsed.success) {
    throw new RenderError(`skills.${name}: ${z.prettifyError(parsed.error)}`)
  }
  return parsed.data
}

function addAgent(
  agents: Map<string, RenderedAgent>,
  { subagent, ctx, skill }: { subagent: Subagent; ctx: PromptContext; skill: string },
): void {
  const { name, description, tools, model } = subagent
  const rendered: RenderedAgent = {
    name,
    frontmatter: {
      name,
      description,
      ...(tools === undefined ? {} : { tools: [...tools] }),
      ...(model === undefined ? {} : { model }),
    },
    body: subagent.prompt.text(ctx),
  }
  const known = agents.get(name)
  if (known !== undefined && JSON.stringify(known) !== JSON.stringify(rendered)) {
    throw new RenderError(`skills.${skill}: another skill launches a different subagent named "${name}"`)
  }
  agents.set(name, rendered)
}
