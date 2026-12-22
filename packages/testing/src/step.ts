import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { HandoffName, StepId } from '@bernard/contracts/ids'
import type { Launch } from '@bernard/orchestrator/ports'
import type { AgentRequest, StepOutcome } from '@bernard/orchestrator/step/step'
import { id } from '#testing/ids.ts'

export function anOutcome(override: Partial<StepOutcome> = {}): StepOutcome {
  return { result: 'passed', openQuestions: [], ...override }
}

/** A first attempt at the `review--validate` step of the first ticket, whose prompt has no params. */
export function aStepRequest(override: Partial<AgentRequest> = {}): AgentRequest {
  return {
    feature: id.FEATURE,
    ticket: id.FIRST_TICKET,
    step: StepId.parse('review--validate'),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('validate'),
    maxSilence: 60_000,
    attempt: 1,
    branch: DEFAULT_BRANCH_NAMING.ticketBranch(id.FEATURE, id.FIRST_TICKET),
    baseBranch: DEFAULT_BRANCH_NAMING.featureBranch(id.FEATURE),
    ...override,
  }
}

export function aLaunch(override: Partial<Launch> = {}): Launch {
  return { prompt: 'Check the ticket.', subagents: [], ...override }
}
