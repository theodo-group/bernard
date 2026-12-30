import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { AgentDecision } from '@bernard/contracts/handoffs/handoff'
import { DecisionId, HandoffName, StepId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { Launch } from '@bernard/orchestrator/ports'
import type { AgentRequest, StepOutcome } from '@bernard/orchestrator/step/step'
import { id } from '#testing/ids.ts'

export function aDecision(override: Partial<AgentDecision> = {}): AgentDecision {
  return {
    id: DecisionId.parse('currency'),
    question: 'Which currency do the totals use?',
    choice: 'EUR',
    why: 'The client invoices in euros.',
    ...override,
  }
}

export function anOutcome(override: Partial<StepOutcome> = {}): StepOutcome {
  return { result: 'passed', decisions: [], ...override }
}

export function anAttemptRef({
  actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
  step = StepId.parse('review--validate'),
  attempt = 1,
}: Partial<Pick<AttemptRef, 'actorId' | 'step' | 'attempt'>> = {}): AttemptRef {
  return new AttemptRef(actorId, { step, attempt })
}

/** A first attempt at the `review--validate` step of the first ticket, whose prompt has no params. */
export function aStepRequest(override: Partial<AgentRequest> = {}): AgentRequest {
  return {
    ref: anAttemptRef(),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('validate'),
    maxSilence: 3_600_000,
    branch: DEFAULT_BRANCH_NAMING.ticketBranch(id.FEATURE, id.FIRST_TICKET),
    baseBranch: DEFAULT_BRANCH_NAMING.featureBranch(id.FEATURE),
    ...override,
  }
}

export function aLaunch(override: Partial<Launch> = {}): Launch {
  return {
    prompt: 'Check the ticket.',
    subagents: [],
    decisionThreshold: 'Log only what a reviewer would want to know.',
    ...override,
  }
}
