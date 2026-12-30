import { type Duration, durationMs } from '@bernard/contracts/duration'
import type { HandoffName, StepId } from '@bernard/contracts/ids'
import { isLivePrompt, type Prompt, type PromptRecord } from '@bernard/contracts/prompt/prompt'
import { type Effort, type ModelTier, TICKETS_STEP } from '@bernard/contracts/step/step'
import { ticketBaseBranch } from '#orchestrator/feature/branch.ts'
import { graphsOfRequest } from '#orchestrator/graph/request-graphs.ts'
import type { Decision } from '#orchestrator/status/answer.ts'
import { nextAttempt } from './history.ts'
import { stepStateOf } from './state.ts'
import type { StepContext, StepRequest, TakenDecision } from './step.ts'

export type CommandSource = ({ command: string } | { script: string }) & { timeout?: Duration | undefined }

export const commandOf = (
  step: { command: string; timeout?: Duration | undefined } | { script: string; timeout?: Duration | undefined },
): CommandSource =>
  'command' in step ? { command: step.command, timeout: step.timeout } : { script: step.script, timeout: step.timeout }

export const promptRecordOf = (prompt: Prompt | PromptRecord): PromptRecord =>
  isLivePrompt(prompt) ? prompt.toJSON() : prompt

export interface AgentWork {
  prompt: PromptRecord
  subagents: string[]
  handoff: HandoffName
  model: ModelTier | undefined
  effort: Effort | undefined
}

type Work = CommandSource | AgentWork

/**
 * A request for a ticket outside a step run, to reach its working copy: the allowed files are put back before the step runs.
 * @public Read by `bernard resume --allow`.
 */
export function ticketRequest(context: StepContext, step: StepId): StepRequest {
  return stepRequest(context, { step, work: { command: 'true' }, failureClasses: undefined })
}

export function stepRequest(
  context: StepContext,
  {
    step,
    work,
    failureClasses,
    lane,
    laneOf,
    siblingSteps = [],
  }: {
    step: StepId
    work: Work
    failureClasses: string[] | undefined
    lane?: StepId | undefined
    laneOf?: StepId | undefined
    siblingSteps?: StepId[] | undefined
  },
): StepRequest {
  const { feedback, answers } = stepStateOf(context, step)
  const failures = (lane === undefined ? undefined : stepStateOf(context, lane).failures) ?? context.failures
  return {
    feature: context.feature,
    step,
    ...workFields(context, work),
    attempt: nextAttempt(context, step),
    ...branches(context),
    ...(context.ticket !== undefined && { ticket: context.ticket }),
    ...(failures !== undefined && { failures }),
    ...scopeFields(context, { step, siblingSteps }),
    ...(laneOf !== undefined && { laneOf }),
    ...(failureClasses !== undefined && failureClasses.length > 0 && { failureClasses }),
    ...(feedback !== undefined && { feedback }),
    ...(answers !== undefined && { answers }),
    ...decisionsFields(context, { step, answers }),
    ...(context.trackerKey !== undefined && { trackerKey: context.trackerKey }),
    ...(step === TICKETS_STEP && context.ticket === undefined && { graphs: graphsOfRequest(context.pipeline) }),
    ...ticketFields(context),
    ...(context.input !== undefined && context.ticket === undefined && { input: context.input }),
  }
}

function decisionsFields(
  context: StepContext,
  { step, answers }: { step: StepId; answers: ReadonlyMap<string, string> | undefined },
): { decisions?: TakenDecision[] } {
  const own = (taken: Extract<Decision, { kind: 'agent' }>) =>
    taken.step === step && taken.ticket === context.ticket && answers?.has(taken.id) === true
  const decisions = [...(context.featureDecisions ?? []), ...context.decisions].flatMap((taken) =>
    taken.kind !== 'agent' || own(taken)
      ? []
      : [
          {
            step: taken.step,
            ...(taken.ticket !== undefined && { ticket: taken.ticket }),
            id: taken.id,
            question: taken.question,
            choice: taken.choice,
            why: taken.why,
            ...(taken.answer !== undefined && { answer: taken.answer }),
          },
        ],
  )
  return decisions.length === 0 ? {} : { decisions }
}

function scopeFields(context: StepContext, { step, siblingSteps }: { step: StepId; siblingSteps: StepId[] }) {
  const recorded = context.pipeline.scopes[step]?.write
  const siblingScopes = [...new Set(siblingSteps.flatMap((sibling) => context.pipeline.scopes[sibling]?.write ?? []))]
  const writeScope =
    recorded !== undefined || siblingScopes.length > 0
      ? [...new Set([...(recorded ?? []), ...context.allowed])]
      : undefined
  const { sharedCheckpoint } = stepStateOf(context, step)
  return {
    ...(writeScope !== undefined && { writeScope }),
    ...(sharedCheckpoint !== undefined && { checkpoint: sharedCheckpoint }),
    ...(writeScope !== undefined && siblingSteps.length > 0 && { siblingScopes }),
  }
}

function workFields(context: StepContext, work: Work) {
  if ('prompt' in work) {
    return {
      ...(context.graph !== undefined && { graph: context.graph }),
      prompt: work.prompt,
      subagents: work.subagents,
      handoff: work.handoff,
      ...(work.model !== undefined && { tier: work.model }),
      ...(work.effort !== undefined && { effort: work.effort }),
      maxSilence: durationMs(context.pipeline.maxSilence),
    }
  }
  return {
    ...('command' in work ? { command: work.command } : { script: work.script }),
    timeout: durationMs(work.timeout ?? context.pipeline.commandTimeout),
  }
}

function ticketFields(context: StepContext) {
  if (context.ticket === undefined) {
    return {}
  }
  return {
    featureBranch: context.naming.featureBranch(context.feature, context.slug),
    featureBase: context.pipeline.baseBranch,
    ...(context.pipeline.delivery.pullRequests === 'per-ticket' && { perTicket: true as const }),
    ...(context.featureTrackerKey !== undefined && { featureTrackerKey: context.featureTrackerKey }),
    ...(context.reports !== undefined && context.reports.length > 0 && { reports: context.reports }),
  }
}

/**
 * A ticket starts from its merge target, its feature's branch or the pipeline's base branch under `per-ticket`
 * (IDR branches-and-pull-requests), whatever its dependencies end on: a dependent gets the code of those that end on
 * `merge`, and the report of those that end on `report` (IDR steps-and-endings).
 */
function branches(context: StepContext): Pick<StepRequest, 'branch' | 'baseBranch'> {
  const { feature, ticket, slug, pipeline, naming } = context
  if (ticket === undefined) {
    return { branch: naming.featureBranch(feature, slug), baseBranch: pipeline.baseBranch }
  }
  return { branch: naming.ticketBranch(feature, ticket), baseBranch: ticketBaseBranch(context) }
}
