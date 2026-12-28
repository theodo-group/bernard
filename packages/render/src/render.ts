import type { FactoryConfig } from '@bernard/contracts/config'
import { type AgentFrontmatter, type SkillFrontmatter, SkillFrontmatterSchema } from '@bernard/contracts/frontmatter'
import type { PromptContext } from '@bernard/contracts/prompt/context'
import { isLivePrompt, isSubagent, toPrompt } from '@bernard/contracts/prompt/prompt'
import type { Subagent } from '@bernard/contracts/prompt/subagent'
import { isInteractive } from '@bernard/contracts/step/step'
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

type Skill = FactoryConfig['skills'][string]

interface DeclaredSkill {
  /** Where the config declares it, as an error names it. */
  at: string
  name: string
  skill: Skill
}

/**
 * Renders each skill a human runs, the ones `skills` declares and the one each interactive step carries, and the
 * subagents they launch. Steps of the same name share one skill: two that differ are refused.
 */
export function renderSkills(config: Pick<FactoryConfig, 'skills' | 'pipelines'>, ctx: PromptContext): RenderOutput {
  const agents = new Map<string, RenderedAgent>()
  const skills = new Map<string, { at: string; rendered: RenderedSkill }>()
  for (const { at, name, skill } of [...calledSkills(config), ...stepSkills(config)]) {
    for (const subagent of skill.subagents ?? []) {
      addAgent(agents, { subagent, ctx, at })
    }
    const rendered: RenderedSkill = {
      name,
      frontmatter: skillFrontmatter(name, { at, skill }),
      body: toPrompt(skill.prompt).text(ctx),
    }
    const known = skills.get(name)
    if (known !== undefined && JSON.stringify(known.rendered) !== JSON.stringify(rendered)) {
      throw new RenderError(
        `${at}: ${known.at} already renders another skill named "${name}": share its step, or give this one another name`,
      )
    }
    skills.set(name, known ?? { at, rendered })
  }
  return { skills: [...skills.values()].map(({ rendered }) => rendered), agents: [...agents.values()] }
}

const calledSkills = ({ skills }: Pick<FactoryConfig, 'skills'>): DeclaredSkill[] =>
  Object.entries(skills).map(([name, skill]) => ({ at: `skills.${name}`, name, skill }))

const stepSkills = ({ pipelines }: Pick<FactoryConfig, 'pipelines'>): DeclaredSkill[] =>
  Object.entries(pipelines).flatMap(([pipeline, { upstream }]) =>
    Object.entries(upstream.steps).flatMap(([name, step]) => {
      if (!isInteractive(step) || !isLivePrompt(step.prompt)) {
        return []
      }
      const { prompt, description, argumentHint } = step
      const subagents = step.subagents?.filter(isSubagent)
      const skill: Skill = { description, prompt, subagents, argumentHint, disableModelInvocation: true }
      return [{ at: `pipelines.${pipeline}.upstream.steps.${name}`, name, skill }]
    }),
  )

function skillFrontmatter(name: string, { at, skill }: { at: string; skill: Skill }): SkillFrontmatter {
  const parsed = SkillFrontmatterSchema.safeParse({
    name,
    description: skill.description,
    'disable-model-invocation': skill.disableModelInvocation,
    'argument-hint': skill.argumentHint,
  })
  if (!parsed.success) {
    throw new RenderError(`${at}: ${z.prettifyError(parsed.error)}`)
  }
  return parsed.data
}

function addAgent(
  agents: Map<string, RenderedAgent>,
  { subagent, ctx, at }: { subagent: Subagent; ctx: PromptContext; at: string },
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
    throw new RenderError(`${at}: another skill launches a different subagent named "${name}"`)
  }
  agents.set(name, rendered)
}
