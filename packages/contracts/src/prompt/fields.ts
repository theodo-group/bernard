import { z } from 'zod'
import type { Issue } from '#contracts/config-checks.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { KebabCase } from '#contracts/ids.ts'
import { modelMissing } from '#contracts/tier-checks.ts'
import { isPrompt, type Prompt } from './prompt.ts'
import { isSlotDeclaration, type SlotDeclaration, type SlotsInput, slotProblems } from './slots.ts'
import type { Subagent } from './subagent.ts'

const isSubagent = (value: unknown): value is Subagent =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  typeof value.name === 'string' &&
  'description' in value &&
  typeof value.description === 'string' &&
  'prompt' in value &&
  typeof value.prompt === 'object' &&
  isPrompt(value.prompt)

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
