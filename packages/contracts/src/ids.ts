import { z } from 'zod'

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const KebabCase = z.string().regex(KEBAB_CASE, 'kebab-case')

export const FeatureName = z
  .string()
  .min(1)
  .refine(
    (name) => !/[/\\]/.test(name) && name !== '.' && name !== '..',
    'must name a single folder: no / or \\, not . or ..',
  )
  .brand<'FeatureName'>()
export type FeatureName = z.infer<typeof FeatureName>

export const TicketId = KebabCase.brand<'TicketId'>()
export type TicketId = z.infer<typeof TicketId>

// Wider than `KebabCase`: a step a graph calls a segment from expands to `<call>--<inner>` (`segment-call.ts`).
export const StepId = z
  .string()
  .regex(/^[a-z0-9]+(--?[a-z0-9]+)*$/, 'kebab-case')
  .brand<'StepId'>()
export type StepId = z.infer<typeof StepId>

export const DeclaredStepId = StepId.regex(KEBAB_CASE, 'kebab-case')

export const SkillName = KebabCase.brand<'SkillName'>()
export type SkillName = z.infer<typeof SkillName>

export const HandoffName = KebabCase.brand<'HandoffName'>()
export type HandoffName = z.infer<typeof HandoffName>

export const BranchName = z.string().min(1).brand<'BranchName'>()
export type BranchName = z.infer<typeof BranchName>

export const OpenQuestionId = z.string().min(1).brand<'OpenQuestionId'>()
export type OpenQuestionId = z.infer<typeof OpenQuestionId>

/** An attempt, as `<where>/<name>`: the environment it ran in, such as a Coder workspace, and its name there. */
export const AttemptId = z.string().min(1).brand<'AttemptId'>()
export type AttemptId = z.infer<typeof AttemptId>

/** A piece of the orchestrator's own work in a working copy, unique in its run, as `<where>/<n>-<kind>`. */
export const WorkId = z.string().min(1).brand<'WorkId'>()
export type WorkId = z.infer<typeof WorkId>
