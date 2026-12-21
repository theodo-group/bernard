import { z } from 'zod'
import { ENDINGS } from './ending.ts'
import { BranchName, FeatureName, HandoffName, SkillName, StepId, TicketId } from './ids.ts'
import { ModelTier } from './step.ts'

const FailureSchema = z.object({
  step: z.object({ id: StepId, attempt: z.int() }),
  class: z.string().optional(),
  error: z.string().optional(),
  handoffDir: z.string().optional(),
  exhausted: z.literal(true).optional(),
})

const RequestGraphSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(z.object({ id: StepId, scope: z.array(z.string()).optional() })),
  ending: z.enum(ENDINGS),
})

const BaseRequest = {
  feature: FeatureName,
  ticket: TicketId.optional(),
  step: StepId,
  attempt: z.int(),
  failures: z.array(FailureSchema).optional(),
  branch: BranchName,
  baseBranch: BranchName,
  featureBranch: BranchName.optional(),
  perTicket: z.literal(true).optional(),
  featureTrackerKey: z.string().optional(),
  featureBase: BranchName.optional(),
  writeScope: z.array(z.string()).optional(),
  checkpoint: z.string().optional(),
  siblingScopes: z.array(z.string()).optional(),
  laneOf: StepId.optional(),
  failureClasses: z.array(z.string()).optional(),
  graphs: z.array(RequestGraphSchema).optional(),
  feedback: z.string().optional(),
  answers: z.record(z.string(), z.string()).optional(),
  trackerKey: z.string().optional(),
  input: z.string().optional(),
  handoffDir: z.string().optional(),
  ticketsHandoffDir: z.string().optional(),
  exhausted: z.literal(true).optional(),
}

const SkillRequestSchema = z.object({
  ...BaseRequest,
  skill: SkillName,
  handoff: HandoffName,
  tier: ModelTier.optional(),
})

const CommandRequestSchema = z.union([
  z.object({ ...BaseRequest, command: z.string(), timeout: z.int() }),
  z.object({ ...BaseRequest, script: z.string(), timeout: z.int() }),
])

export const StepRequestJsonSchema = z.union([SkillRequestSchema, CommandRequestSchema])
