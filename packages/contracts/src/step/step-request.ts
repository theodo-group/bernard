import { z } from 'zod'
import { BranchName, FeatureName, HandoffName, KebabCase, StepId, TicketId } from '#contracts/ids.ts'
import { ENDINGS } from '#contracts/pipeline/ending.ts'
import { PromptRecordSchema } from '#contracts/prompt/prompt.ts'
import { ModelTier } from './step.ts'

const FailureSchema = z.object({
  step: z.object({ id: StepId, attempt: z.int() }),
  class: z.string().optional(),
  error: z.string().optional(),
  handoffDir: z.string().optional(),
  exhausted: z.literal(true).optional(),
})

const TakenDecisionSchema = z.object({
  step: StepId,
  ticket: TicketId.optional(),
  id: z.string(),
  question: z.string(),
  choice: z.string(),
  why: z.string(),
  answer: z.string().optional(),
})

const RequestGraphSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(z.object({ id: StepId, scope: z.array(z.string()).optional() })),
  ending: z.enum(ENDINGS),
})

const DependencyReportSchema = z.object({ ticket: TicketId, step: StepId, handoffDir: z.string().optional() })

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
  decisions: z.array(TakenDecisionSchema).optional(),
  trackerKey: z.string().optional(),
  input: z.string().optional(),
  handoffDir: z.string().optional(),
  ticketsHandoffDir: z.string().optional(),
  reports: z.array(DependencyReportSchema).optional(),
  ticketStepHandoffs: z.array(z.string()).optional(),
  exhausted: z.literal(true).optional(),
}

// Warning: `prompt` and `subagents` are optional: a request a past run wrote named its `skill` instead (ADR-0075).
const AgentRequestSchema = z.object({
  ...BaseRequest,
  graph: z.string().optional(),
  prompt: PromptRecordSchema.optional(),
  subagents: z.array(KebabCase).optional(),
  handoff: HandoffName,
  tier: ModelTier.optional(),
})

const CommandRequestSchema = z.union([
  z.object({ ...BaseRequest, command: z.string(), timeout: z.int() }),
  z.object({ ...BaseRequest, script: z.string(), timeout: z.int() }),
])

export const StepRequestJsonSchema = z.union([AgentRequestSchema, CommandRequestSchema])
