import { z } from 'zod'
import { forEachDeclaredStep, type Issue, type IssuePath } from '#contracts/config-checks.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { KebabCase } from '#contracts/ids.ts'
import type { PipelineDefinition } from '#contracts/pipeline.ts'
import { listed } from '#contracts/problem.ts'
import type { Segments } from '#contracts/segment.ts'
import { isAgent, isInteractive } from '#contracts/step.ts'
import { modelMissing } from '#contracts/tier-checks.ts'
import { isLivePrompt, isPrompt, isSubagent, type Prompt } from './prompt.ts'
import { isSlotDeclaration, type SlotDeclaration, type SlotsInput, slotProblems } from './slots.ts'
import type { Subagent } from './subagent.ts'

export interface CoreSlotsInput extends SlotsInput<typeof coreSlots> {}

export const SlotsSchema = z.custom<CoreSlotsInput>().default({})

export const OwnSlotsSchema = z
  .custom<SlotDeclaration>(isSlotDeclaration, {
    error: 'slots declared with defineSlots: text, a function returning text, or required()',
  })
  .default({})

export const SkillsSchema = z
  .record(
    KebabCase,
    z.strictObject({
      description: z.string().min(1),
      prompt: z.custom<Prompt | string>(isPrompt, { error: 'a prompt, built with definePrompt, or text' }),
      subagents: z.array(z.custom<Subagent>(isSubagent, { error: 'a subagent, built with defineAgent' })).optional(),
      argumentHint: z.string().min(1).optional(),
      disableModelInvocation: z.boolean().optional(),
    }),
  )
  .default({})

type PromptFields = Parameters<typeof modelMissing>[0] & {
  slots: unknown
  ownSlots: SlotDeclaration
  skills: z.output<typeof SkillsSchema>
  segments: Segments
  pipelines?: Record<string, PipelineDefinition> | undefined
}

/** A project's own slot named as a core one, the slots that do not fit the core's and the project's own, a skill's subagent on a tier the harness does not map. */
export const promptFieldIssues = (config: PromptFields, issue: Issue) => {
  for (const name of Object.keys(config.ownSlots).filter((key) => Object.hasOwn(coreSlots, key))) {
    issue(`"${name}" is a core slot: fill it under "slots", or give the project's own slot another name`, [
      'ownSlots',
      name,
    ])
  }
  for (const problem of slotProblems({ ...coreSlots, ...config.ownSlots }, config.slots)) {
    issue(problem, ['slots'])
  }
  for (const [name, skill] of Object.entries(config.skills)) {
    for (const [index, subagent] of (skill.subagents ?? []).entries()) {
      const missing = subagent.model === undefined ? undefined : modelMissing(config, subagent.model)
      if (missing !== undefined) {
        issue(`"${subagent.model}" has no model in ${missing}`, ['skills', name, 'subagents', index, 'model'])
      }
    }
  }
}

const skillsListed = (skills: Record<string, unknown>) =>
  Object.keys(skills).length === 0 ? 'no skill is declared in `skills`' : listed('skills', Object.keys(skills))

const interactiveSkillIssues = (
  skills: Record<string, unknown>,
  { name, step, path, issue }: { name: string; step: { skill?: string | undefined }; path: IssuePath; issue: Issue },
) => {
  const skill = step.skill ?? name
  if (!Object.hasOwn(skills, skill)) {
    issue(`"${skill}" is not a skill: ${skillsListed(skills)}`, step.skill === undefined ? path : [...path, 'skill'])
  }
}

const agentStepIssues = (
  step: { prompt: unknown; subagents?: unknown[] | undefined },
  { path, issue }: { path: IssuePath; issue: Issue },
) => {
  if (!isLivePrompt(step.prompt)) {
    issue('a prompt, built with definePrompt, or text', [...path, 'prompt'])
  }
  for (const [index, subagent] of (step.subagents ?? []).entries()) {
    if (!isSubagent(subagent)) {
      issue('a subagent, built with defineAgent', [...path, 'subagents', index])
    }
  }
}

export const stepPromptIssues = (config: PromptFields, issue: Issue) => {
  forEachDeclaredStep(config, ({ name, step }, path) => {
    if (isInteractive(step)) {
      interactiveSkillIssues(config.skills, { name, step, path, issue })
    } else if (isAgent(step)) {
      agentStepIssues(step, { path, issue })
    }
  })
}
