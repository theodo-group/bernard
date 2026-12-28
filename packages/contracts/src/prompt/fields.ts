import { z } from 'zod'
import { forEachDeclaredStep, type Issue, type IssuePath } from '#contracts/config/config-checks.ts'
import { modelMissing } from '#contracts/config/tier-checks.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { KebabCase } from '#contracts/ids.ts'
import type { PipelineDefinition } from '#contracts/pipeline/pipeline.ts'
import type { Segments } from '#contracts/pipeline/segment.ts'
import { isAgent, isCall, isInteractive } from '#contracts/step/step.ts'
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
    subagentModelIssues(config, { subagents: skill.subagents ?? [], path: ['skills', name], issue })
  }
}

const subagentModelIssues = (
  config: PromptFields,
  { subagents, path, issue }: { subagents: unknown[]; path: IssuePath; issue: Issue },
) => {
  for (const [index, subagent] of subagents.entries()) {
    const model = isSubagent(subagent) ? subagent.model : undefined
    const missing = model === undefined ? undefined : modelMissing(config, model)
    if (missing !== undefined) {
      issue(`"${model}" has no model in ${missing}`, [...path, 'subagents', index, 'model'])
    }
  }
}

const promptIssues = (prompt: unknown, { path, issue }: { path: IssuePath; issue: Issue }) => {
  if (typeof prompt === 'function') {
    issue('this prompt is a function: call it, as in implement(), with its params when it takes some', path)
  } else if (!isLivePrompt(prompt)) {
    issue('a prompt, built with definePrompt, or text', path)
  }
}

const carriedPromptIssues = (
  step: { prompt: unknown; subagents?: unknown[] | undefined },
  { path, issue }: { path: IssuePath; issue: Issue },
) => {
  promptIssues(step.prompt, { path: [...path, 'prompt'], issue })
  for (const [index, subagent] of (step.subagents ?? []).entries()) {
    if (!isSubagent(subagent)) {
      issue('a subagent, built with defineAgent', [...path, 'subagents', index])
    }
  }
}

export const stepPromptIssues = (config: PromptFields, issue: Issue) => {
  forEachDeclaredStep(config, ({ step }, path) => {
    if (isInteractive(step)) {
      carriedPromptIssues(step, { path, issue })
      subagentModelIssues(config, { subagents: step.subagents ?? [], path, issue })
    } else if (isAgent(step)) {
      carriedPromptIssues(step, { path, issue })
    } else if (isCall(step)) {
      for (const [name, prompt] of Object.entries(step.prompts ?? {})) {
        promptIssues(prompt, { path: [...path, 'prompts', name], issue })
      }
    }
  })
}
