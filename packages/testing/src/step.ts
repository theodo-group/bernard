import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { HandoffName, SkillName, StepId } from '@bernard/contracts/ids'
import type { Launch } from '@bernard/orchestrator/ports'
import type { SkillRequest, StepOutcome } from '@bernard/orchestrator/step/step'
import { id } from '#testing/ids.ts'

export function anOutcome(override: Partial<StepOutcome> = {}): StepOutcome {
  return { result: 'passed', openQuestions: [], ...override }
}

/** A first attempt at the `review--validate` step of the first ticket, which runs the `checks` skill. */
export function aStepRequest(override: Partial<SkillRequest> = {}): SkillRequest {
  return {
    feature: id.FEATURE,
    ticket: id.FIRST_TICKET,
    step: StepId.parse('review--validate'),
    skill: SkillName.parse('checks'),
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
