import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { AgentDecision } from '@bernard/contracts/handoffs/handoff'
import type { BranchName, DecisionId, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import type { Ending } from '@bernard/contracts/pipeline/ending'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { PromptRecord } from '@bernard/contracts/prompt/prompt'
import type { MachinePlatform, UsageRunner } from '@bernard/contracts/record/usage'
import type { Effort, ModelTier } from '@bernard/contracts/step/step'
import type { Decision } from '#orchestrator/status/answer.ts'
import type { TicketRef } from '#orchestrator/ticket/ticket-ref.ts'
import type { StepState } from './state.ts'

type StepResult = 'passed' | 'failed' | 'blocked'

export interface StepAttempt {
  step: StepId
  ticket?: TicketId
  attempt: number
  result: StepResult | 'crashed'
  failureClass?: string
}

/**
 * What an attempt, one harness session or one command, used. A field a harness cannot give stays absent, never 0.
 * The runner measures `durationMs`, `cpuMs` and `peakMemoryBytes`; the harness driver reads the rest from the
 * session's output.
 */
export interface Usage {
  durationMs: number
  inputTokens?: number
  outputTokens?: number
  /** Claude Code. */
  costUsd?: number
  /** Copilot. */
  aiCredits?: number
  cpuMs?: number
  peakMemoryBytes?: number
  machine?: Machine
}

interface Machine {
  runner: UsageRunner
  platform: MachinePlatform
  method: string
}

export type MachineUsage = Pick<Usage, 'cpuMs' | 'peakMemoryBytes' | 'machine'>

/** What a harness driver reads of a session's usage: everything but what the runner measures. */
export type HarnessUsage = Omit<Usage, 'durationMs' | keyof MachineUsage>

export interface Session {
  usage: Usage
  model?: string | undefined
  tier?: ModelTier | undefined
  effort?: Effort | undefined
}

export interface StepRun {
  outcome: SessionOutcome
  session?: Session | undefined
}

/** What every request carries, whatever the step runs. */
interface BaseRequest {
  feature: FeatureName
  ticket?: TicketId
  step: StepId
  attempt: number
  /** The failed attempts that sent the ticket back to this step: one for a plain step. */
  failures?: Failure[]
  /** The branch the step works on: its ticket's, or its feature's for a step of the feature (IDR branches-and-pull-requests). */
  branch: BranchName
  /** The branch the work starts from and its pull request targets: the pipeline's base branch for a feature step. */
  baseBranch: BranchName
  /**
   * A ticket's: the feature's branch. The ticket lands there when its graph ends on `merge`, and the feature's pull
   * request has it as its head (IDR steps-and-endings).
   */
  featureBranch?: BranchName
  /** A ticket's: the tracker issue of its feature, the scope of the feature's pull request. `trackerKey` is the ticket's own. */
  featureTrackerKey?: string
  /**
   * A ticket's: the branch the feature's pull request targets, its pipeline's base branch.
   */
  featureBase?: BranchName
  writeScope?: string[]
  checkpoint?: string
  siblingScopes?: string[]
  laneOf?: StepId
  /** The failure classes the step's `onFail` routes apart from its default route (IDR failures-and-human-events). */
  failureClasses?: string[]
  graphs?: RequestGraph[]
  /** What a reviewer asked the step to change in its work. */
  feedback?: string
  answers?: ReadonlyMap<DecisionId, string>
  decisions?: TakenDecision[]
  /** The tracker issue of the work: the ticket's, or the feature's for the feature's own steps. */
  trackerKey?: string
  /** The feature input, the specification the feature started from: on the feature's own steps only. */
  input?: string
  /**
   * Where, in the working copy, the runner writes the step's handoff, as `handoff.json`, and the step writes the
   * files it produced for review. It is stored in the ticket's record (IDR records-and-resume).
   */
  handoffDir?: string
  /**
   * A ticket's steps only: where, in the working copy, the runner copied the `handoff.json` of the `tickets` attempt
   * that created the ticket.
   */
  ticketsHandoffDir?: string
  /**
   * A ticket's steps only: the tickets it depends on whose graph ends on `report`, each with its last step. The runner
   * sets `handoffDir`, where, in the working copy, it copied the `handoff.json` of that step's last passed attempt.
   */
  reports?: DependencyReport[]
  ticketStepHandoffs?: string[]
}

export interface DependencyReport {
  ticket: TicketId
  step: StepId
  handoffDir?: string
}

export interface RequestGraph {
  name: string
  description?: string
  steps: { id: StepId; scope?: string[] }[]
  ending: Ending
}

/** One agent step: a session on its prompt, in a fresh harness session (ADR-0005). */
export interface AgentRequest extends BaseRequest {
  graph?: string
  prompt: PromptRecord
  subagents: string[]
  handoff: HandoffName
  tier?: ModelTier
  effort?: Effort
  /** In milliseconds: how long the session may write nothing before the runner stops it, the pipeline's `maxSilence`. */
  maxSilence: number
}

/** One step that runs a shell command in the working copy, with no harness session. */
export type CommandRequest = BaseRequest &
  ({ command: string } | { script: string }) & {
    /** In milliseconds: the step's own, or the pipeline's `commandTimeout`. */
    timeout: number
  }

/** What the orchestrator asks for: one step. */
export type StepRequest = AgentRequest | CommandRequest

export const isCommandRequest = (request: StepRequest): request is CommandRequest =>
  'command' in request || 'script' in request

/** A request as JSON carries it, to a session or to the trace: its answers as an object. */
type JsonAnswers<R> = R extends R ? Omit<R, 'answers'> & { answers?: Record<string, string> } : never
export type StepRequestJson = JsonAnswers<StepRequest>

export function requestJson({ answers, ...request }: StepRequest): StepRequestJson {
  return { ...request, ...(answers !== undefined && { answers: Object.fromEntries(answers) }) }
}

export interface TakenDecision {
  step: StepId
  ticket?: TicketId
  id: DecisionId
  question: string
  choice: string
  why: string
  answer?: string
}

/** A failed attempt that sent the ticket back to a step. */
export interface Failure {
  step: { id: StepId; attempt: number }
  class?: string
  error?: string
  handoffDir?: string
  exhausted?: true
}

/** What the machine branches on and logs: the first key of the session's answer (IDR handoffs-and-review). */
export interface StepOutcome {
  /** `failed` asks for another iteration: validation is red, or the review found blocking or major defects. */
  result: StepResult
  failureClass?: string | undefined
  error?: string | undefined
  decisions: AgentDecision[]
  /** Returned by the `tickets` step. */
  tickets?: TicketRef[] | undefined
  /** Returned by the feature's first step: names the feature's branch. */
  slug?: string | undefined
  /** Set by the orchestrator, never by a session: the files it restored after a write outside the write scope. */
  restored?: string[] | undefined
}

/** What a session returns when its step has a write scope: the outcome is not final until the scope check ran. */
export type SessionOutcome = StepOutcome & { scopeCheck?: { checkpoint: string } }

/** What the scope check settles: the outcome after it, or that the checkpoint is gone and the step runs again. */
export type ScopeVerdict = StepOutcome | { restart: true }

/**
 * What a step's session ends with (IDR handoffs-and-review): the outcome for the orchestrator, and the handoff for
 * the next steps, which the runner writes to the step's handoff directory.
 */
export interface StepAnswer {
  outcome: StepOutcome
  handoff: Record<string, unknown>
}

export interface StepContext {
  feature: FeatureName
  ticket?: TicketId
  pipeline: Pipeline
  naming: BranchNaming
  graph?: string | undefined
  /** A ticket's: the tickets it depends on whose graph ends on `report`, each with its report step. */
  reports?: DependencyReport[] | undefined
  /** The feature's slug, once its first step named it. */
  slug?: string | undefined
  /** The tracker issue the feature started from, or the one the ticket follows. */
  trackerKey?: string | undefined
  /** A ticket's: the tracker issue its feature started from. */
  featureTrackerKey?: string | undefined
  /** The feature input: the specification of a feature started from a tracker issue. */
  input?: string | undefined
  /** The state of each step run or waited on, under its id. */
  steps: Record<StepId, StepState>
  /** The failed attempts that sent the ticket back; cleared once the step they were meant for has passed. */
  failures?: Failure[] | undefined
  /** The human block in force: the step it parked, and why; `byFeature` when the feature's block fanned out to it. */
  blocked?: { step: StepId; reason: string; byFeature?: true } | undefined
  /** The paths a human allowed the ticket's scoped steps to write, over all its allowances. */
  allowed: string[]
  /** The step a retry from the parking state runs again. */
  resume?: StepId | undefined
  decisions: Decision[]
  featureDecisions?: Decision[] | undefined
  history: StepAttempt[]
}
