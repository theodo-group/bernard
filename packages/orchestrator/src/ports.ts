import type { ActorId } from '@bernard/contracts/actor-id'
import type { NeutralTool } from '@bernard/contracts/frontmatter'
import type { TicketId } from '@bernard/contracts/ids'
import type { Effort, ModelTier } from '@bernard/contracts/step/step'
import type { RecordLine } from './record/layout.ts'
import type {
  AgentRequest,
  HarnessUsage,
  ScopeVerdict,
  Session,
  SessionOutcome,
  StepAnswer,
  StepRequest,
  StepRun,
} from './step/step.ts'
import type { TicketRef } from './ticket/ticket-ref.ts'

export function stepModel(
  request: AgentRequest,
  { override, models }: { override: string | undefined; models: Partial<Record<ModelTier, string>> },
): string | undefined {
  return override ?? (request.tier === undefined ? undefined : models[request.tier])
}

export function stepEffort(request: AgentRequest, efforts: Partial<Record<ModelTier, Effort>>): Effort | undefined {
  return request.effort ?? (request.tier === undefined ? undefined : efforts[request.tier])
}

export interface LaunchSubagent {
  name: string
  description: string
  tools?: readonly NeutralTool[]
  model?: ModelTier
  prompt: string
}

export interface Launch {
  prompt: string
  subagents: readonly LaunchSubagent[]
  decisionThreshold: string
}

/**
 * How to run one step in a harness: the command that starts its session, and how to read the outcome from
 * that session's output. One per harness; a runner executes the command where the step's working copy is.
 */
export interface HarnessDriver {
  command: (request: AgentRequest, start: { launch: Launch; folder: string }) => string[]
  files?: (launch: Launch) => Record<string, string>
  model: (request: AgentRequest) => string | undefined
  effort: (request: AgentRequest) => Effort | undefined
  /** The variables the session needs, such as the harness's credentials. Read on the orchestrator's machine. */
  environment: () => Record<string, string>
  /** Throws when the session gave no answer that matches its handoff's schema: the run crashed. */
  answer: (request: AgentRequest, output: string) => StepAnswer
  /**
   * One line of the session's output, as a human follows it, the session's usage once it is known, and the model
   * the session reports it runs on.
   */
  readable: (line: string) => { text?: string; usage?: HarnessUsage; model?: string }
}

/** Aborted when a human blocks the step while its session runs: a runner that can stop the session does. */
export interface StepRunOptions {
  signal?: AbortSignal
}

export class StepNotFoundError extends Error {}

export class StepCrash extends Error {
  readonly session: Session

  constructor(message: string, session: Session) {
    super(message)
    this.session = session
  }
}

/** Runs one step. The runner adapters implement it with the harness's driver; tests and simulations fake it. */
export interface StepRunner {
  run: (request: StepRequest, options?: StepRunOptions) => Promise<StepRun>
  rejoin?: (request: StepRequest, options?: StepRunOptions) => Promise<StepRun>
  /** Needed to check write scopes (ADR-0014). */
  workingCopy?: WorkingCopy
}

/**
 * Wraps each step's session, then its write scope check: the feature's records replay their results, or record
 * the result of the live run, or of the step a stopped run started, which `rejoin` follows again (ADR-0020, ADR-0021).
 */
export interface StepRecorder {
  run: (
    request: StepRequest,
    steps: StepRunOptions & {
      live: () => Promise<StepRun>
      rejoin?: (() => Promise<StepRun>) | undefined
    },
  ) => Promise<SessionOutcome>
  check: (request: StepRequest, steps: StepRunOptions & { live: () => Promise<ScopeVerdict> }) => Promise<ScopeVerdict>
  replaying: (request: StepRequest) => boolean
}

export type TrackedKeys = Partial<Record<TicketId, string>>

/** Warning: `created` records a key as soon as its issue exists: await it before the next create. */
export type TrackLive = (
  missing: TicketRef[],
  options: {
    tickets: TicketRef[]
    recorded: TicketId[]
    created: (ticket: TicketId, trackerKey: string) => Promise<void>
  },
) => Promise<void>

export interface TrackRecorder {
  track: (tickets: TicketRef[]) => Promise<TrackedKeys>
}

/**
 * Commits one line to its actor's record; a runner adapter implements it. It never rejects: a line that
 * cannot be written is a warning of the caller's, and the run goes on (ADR-0017).
 */
export type AppendRecord = (actorId: ActorId, line: RecordLine) => Promise<void>

export type CrashListener = (request: StepRequest, error: Error) => void

export class ReplayedCrash extends Error {}

/**
 * Reads and restores the files a step runs on: the working copy of its ticket, or of its feature for an
 * upstream step. Tickets in parallel each have their own.
 */
export interface WorkingCopy {
  /**
   * A checkpoint of the files before the step, committed or not, once its working copy is set up for it: for a step
   * `rejoin`ed, the one taken when it started.
   */
  checkpoint: (request: StepRequest, options?: { rejoin?: boolean; given?: string }) => Promise<string>
  holdsCheckpoint: (request: StepRequest, checkpoint: string) => Promise<boolean>
  changedSince: (
    request: StepRequest,
    options: { checkpoint: string; timeout?: number | undefined },
  ) => Promise<string[]>
  restore: (
    request: StepRequest,
    options: { checkpoint: string; paths: string[]; timeout?: number | undefined },
  ) => Promise<void>
  /**
   * Saves, in the request's `handoffDir`, the patch of the changes to `paths` since the checkpoint, as `out-of-scope.patch`
   * (`out-of-scope-<n>.patch` when a crash retry of the same attempt saves again). The record is pushed to the forge:
   * a binary file and a file that holds a secret are left out, and the patch is empty when it keeps none. Returns the
   * paths it did not keep.
   */
  saveOutside: (request: StepRequest, options: { checkpoint: string; paths: string[] }) => Promise<string[]>
  /**
   * Applies the files of a saved patch that match `paths`; with `check`, only checks that they would apply. The patch
   * is the latest one `saveOutside` kept in the attempt's handoff directory: none there fails, an empty one or one
   * already applied is no change.
   */
  applyPatch: (request: StepRequest, options: { paths: string[]; check: boolean }) => Promise<void>
}

export const missingRunner: StepRunner = {
  run: async () => {
    throw new Error('no step runner: pass one to createFeatureMachine / createTicketMachine')
  },
}

export const idleRunner: StepRunner = {
  run: () => new Promise<never>(() => {}),
}
