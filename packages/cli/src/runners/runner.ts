import type { FactoryConfig, SupervisorKind } from '@bernard/contracts/config'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { AttemptId, BranchName, FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import type { Effort } from '@bernard/contracts/step/step'
import { type HarnessDriver, type Launch, StepCrash, type StepRunner } from '@bernard/orchestrator/ports'
import { attemptDir, type RecordLine, type RecordOwner } from '@bernard/orchestrator/record/layout'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import type { AgentRequest, StepOutcome, StepRequest, Usage } from '@bernard/orchestrator/step/step'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import type { Secrets } from '#cli/secrets.ts'
import type { Choose } from '#cli/terminal/pick.ts'

export type TicketOwner = Required<Pick<RecordOwner, 'feature' | 'ticket'>>

/** A runner adapter (IDR ports-and-adapters): it runs the harness's sessions where each ticket's working copy lives. */
export interface Runner extends StepRunner {
  rejoin: NonNullable<StepRunner['rejoin']>
  /** Checks, before anything else, that the runner can create the environments, and fixes what it may. */
  prepare: (options: { checked: boolean }) => Promise<void>
  /**
   * Frees what a ticket holds once it is `DONE`, such as a workspace's CPU, memory and services. A `landed` ticket
   * also loses its branch, on the remote and locally, once its working copy is gone: its commits are on the
   * feature's branch (ADR-0041).
   */
  release: (owner: TicketOwner, options?: { landed?: boolean }) => Promise<void>
  /**
   * Frees what a ticket that waits on a human holds while it waits, such as a workspace's CPU and memory, and keeps
   * its disk, branch and database: the next step that reaches its working copy starts it again. It records no Block.
   */
  park: (feature: FeatureName, ticket: TicketId) => Promise<void>
  /**
   * Frees what the feature's own working copy holds once the feature is delivered. Its branch stays. `archived` tells
   * whether the run's trace was archived where it outlives its host, once the run wrote its end, and `pushed` whether
   * every record it committed reached the remote.
   */
  releaseFeature: (feature: FeatureName, release: { archived: boolean; pushed: boolean }) => Promise<void>
  /**
   * Frees what the feature's own working copy, and the tickets' it still holds, take once the run is over undone, such
   * as a workspace's CPU and memory: their disk and branch stay, and a resumed run starts them again (ADR-0082). Once
   * per run: a later call does nothing. `archived` tells whether the run's trace was archived where it outlives its
   * host.
   */
  parkFeature: (feature: FeatureName, park: { archived: boolean }) => Promise<void>
  /**
   * The files of a folder of the owner's working copy, as a base64 tar of paths from its root, for `Records.append`
   * (IDR records-and-resume). An empty text when the folder or the working copy is missing.
   */
  packFiles: (owner: RecordOwner, dir: string) => Promise<string>
  /**
   * Writes a file at a path from the root of the owner's working copy, made ready from the base branch when it has
   * none yet, and replaces the one there. Under `.pipeline/`, it is git-excluded: no code branch holds it.
   */
  placeFile: (
    owner: RecordOwner & Partial<Pick<StepRequest, 'branch' | 'baseBranch'>>,
    file: { path: string; content: string },
  ) => Promise<void>
  /**
   * Commits the documents of the feature's folder a passed upstream step wrote, on the feature's branch, and pushes it,
   * naming it with the slug the step returned: its tickets start from it (IDR branches-and-pull-requests). The line is the one that closes the
   * step; any other line publishes nothing.
   */
  publishDocuments: (feature: FeatureName, line: RecordLine) => Promise<void>
  /** Makes the owner's working copy ready, from the base branch when it has none yet. */
  readyWorkingCopy: (owner: RecordOwner & Partial<Pick<StepRequest, 'baseBranch'>>) => Promise<void>
  /**
   * Stops the run's steps: none starts or settles any more, and the ones attached to the run, which a signal sent to the
   * run alone would leave running, are stopped.
   */
  stopAttached: () => Promise<void>
  readTicketFile: (feature: FeatureName, ticket: TicketId) => Promise<string | undefined>
  /**
   * Forgets a ticket, for a run that starts the feature again: its working copy and its local branch go, and its
   * branch on the remote is reset to the given base branch, so that it starts again from its base.
   */
  discard: (owner: TicketOwner, baseBranch: BranchName) => Promise<void>
  /**
   * Resets the feature's branch to the given base branch, for a run that starts the feature again: every
   * commit of an earlier run goes, its name stays (ADR-0029). Pushed when the branch has an upstream.
   */
  restartFeature: (feature: FeatureName, baseBranch: BranchName) => Promise<void>
  /**
   * The slug of the branch the feature's working copy is on, once a step named it: a run that starts again
   * keeps it (IDR branches-and-pull-requests). Undefined while the branch is unnamed.
   */
  featureSlug: (feature: FeatureName) => Promise<string | undefined>
}

/**
 * The request, with where the step writes its handoff and, when a failure sent it there, where the failed
 * attempt wrote its own: `<step>-<attempt>` in the ticket's record (IDR records-and-resume).
 */
export function withHandoffDirs(features: string, request: StepRequest): StepRequest {
  const dir = (step: StepId, attempt: number) => attemptDir(features, { owner: request, step, attempt })
  const { failures } = request
  return {
    ...request,
    ...(failures !== undefined && {
      failures: failures.map((failure) => ({ ...failure, handoffDir: dir(failure.step.id, failure.step.attempt) })),
    }),
    handoffDir: dir(request.step, request.attempt),
  }
}

/**
 * Gives each step its handoff directory in the ticket's record, and the failed attempt's that sent it there
 * (IDR records-and-resume).
 */
export function withHandoffs(runner: Runner, features: string): Runner {
  const { workingCopy } = runner
  return {
    ...runner,
    run: (request, options) => runner.run(withHandoffDirs(features, request), options),
    rejoin: (request, options) => runner.rejoin(withHandoffDirs(features, request), options),
    ...(workingCopy && {
      workingCopy: {
        ...workingCopy,
        saveOutside: (request, options) => workingCopy.saveOutside(withHandoffDirs(features, request), options),
      },
    }),
  }
}

export class ReportedCrash extends StepCrash {}

/**
 * The tickets to park now: each one that waits on a human and is not parked yet, apart from those in `busy`, which the run
 * is still moving on. A ticket that no longer waits leaves `parked`, so that it parks again at its next wait.
 */
export function ticketsToPark(
  view: Pick<FeatureView, 'tickets'>,
  { parked, busy }: { parked: Set<TicketId>; busy: ReadonlySet<string> },
): TicketId[] {
  const toPark: TicketId[] = []
  for (const { ticket, state } of view.tickets) {
    if (state !== 'waiting') {
      parked.delete(ticket)
    } else if (!parked.has(ticket) && !busy.has(ticket)) {
      parked.add(ticket)
      toPark.push(ticket)
    }
  }
  return toPark
}

export type WorkEvent = Extract<TraceEntry, { type: 'work.queued' | 'work.start' | 'work.end' }>

/** Where a ticket's working copy lives: the path or name its runner gives its environment. */
export type TicketEnvironment = string

/** What a runner reports while it works, for the run's trace. `where` names the environment of a ticket. */
export type RunnerEvent =
  | WorkEvent
  | {
      type: 'environment'
      where: TicketEnvironment
      action: 'create' | 'start' | 'restart' | 'update' | 'stop' | 'wait'
      error?: string
      waited?: number
    }
  | { type: 'environment'; where: TicketEnvironment; action: 'queue'; ticket?: TicketId; place: number; of: number }
  | { type: 'environment'; where: TicketEnvironment; action: 'unqueue'; ticket?: TicketId; error?: string }
  | { type: 'warning'; message: string }
  | {
      type: 'step.start'
      where: TicketEnvironment
      request: StepRequest
      attemptId: AttemptId
      model?: string | undefined
      supervisor: SupervisorKind
      rejoined?: true
    }
  | {
      type: 'step.end'
      /** Absent when the crash is the run's, told before any environment took the step. */
      where?: TicketEnvironment
      request: StepRequest
      outcome?: StepOutcome
      /** The handoff the session answered with, as the runner wrote it to the step's handoff directory. */
      handoff?: Record<string, unknown>
      error?: string
      usage?: Usage
      /** A command step's exit code. */
      exitCode?: number
      model?: string | undefined
      effort?: Effort | undefined
    }

export interface RunnerContext {
  naming: BranchNaming
  driver: HarnessDriver
  launchOf: (request: AgentRequest) => Launch
  /** The run's telemetry, where each session's raw output and readable log are written (IDR telemetry-and-viewer). */
  telemetry: RunWriter
  /** The project's features folder, where each record lives (IDR records-and-resume). */
  features: string
  /** The project's checkout on this machine, as an absolute path. */
  root: string
  /** The project's git-ignored folder for working files, from its root. */
  scratch: string
  /** The environment of the process that runs the factory: the local runner takes the machine's variables from it, the Coder runner runs `coder` in it. */
  env: Record<string, string | undefined>
  /** What keeps the secrets of the factory's variables out of the records and handoffs it commits (IDR records-and-resume). */
  secrets: Secrets
  pollMs?: number | undefined
  onEvent: (event: RunnerEvent) => void
  /** An error the run cannot go on after, such as a workspace that never finishes building. */
  onFatal: (error: Error) => void
}

export interface RunnerSetup {
  /** Asks a yes or no question at the terminal. Undefined without a TTY: the check never prompts then. */
  ask?: ((question: string) => Promise<boolean>) | undefined
  choose?: Choose | undefined
  /** Pushes a missing template without asking. */
  yes: boolean
  /** The environment of the process that runs the factory: the entry point gives each runner its variables from it. */
  env: Record<string, string | undefined>
  say: (line: string) => void
}

export type LeftAttempt = RecordOwner & { step: StepId; attempt: number }

export type Stranded = LeftAttempt & { package: string }

export type FindStranded = (
  config: FactoryConfig['adapters']['runner'],
  found: {
    checkout: { root: string; scratch: string; env: Record<string, string | undefined> }
    attempts: LeftAttempt[]
  },
) => Promise<Stranded[]>

export type CheckRunner = (
  config: FactoryConfig['adapters']['runner'],
  checking: { checkout: { root: string; scratch: string }; setup: RunnerSetup },
) => Promise<void>

/** Builds the runner adapter the project's config names: the entry point wires it, so the port imports no adapter. */
export type CreateRunner = (
  config: FactoryConfig['adapters']['runner'],
  runner: { context: RunnerContext; setup: RunnerSetup },
) => Runner
