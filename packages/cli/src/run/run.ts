import type { EnvSpec } from '@bernard/contracts/env'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import { startFeature } from '@bernard/orchestrator/record/record'
import { inboxOf } from '#cli/answers/inbox.ts'
import { factoryVersion } from '#cli/overlay/factory-version.ts'
import { heldBy, whileTaken } from '#cli/processes/lock.ts'
import { chosenPipeline, featureLock, openProject, type Project } from '#cli/project.ts'
import type { CreateRecords } from '#cli/records/port.ts'
import { clearRecords } from '#cli/records/records.ts'
import type { CreateRunner, FindStranded } from '#cli/runners/runner.ts'
import { drive } from '#cli/session/drive.ts'
import { resume } from '#cli/session/resume.ts'
import { open } from '#cli/session/session.ts'
import type { CreateTelemetry } from '#cli/telemetry.ts'
import type { Choose } from '#cli/terminal/pick.ts'
import type { CreateTracker } from '#cli/trackers/tracker.ts'
import { refuseTrackedKey, resolveFeature } from '#cli/trackers/tracker.ts'

export interface RunOptions {
  cwd: string
  feature: FeatureName
  /** The pipeline of the config to run a new feature through. Without it, the config's `defaultPipeline`. */
  pipeline?: string
  model?: string
  /** The environment of the process that runs the factory. Only the entry point reads the process's. */
  env: Record<string, string | undefined>
  /** The variables the adapters read, wired by the entry point: the values of their secret ones never reach a record. */
  adapterEnvs: readonly EnvSpec[]
  /** The runner adapter the project's config names, wired by the entry point. */
  createRunner: CreateRunner
  /** The records adapter the project's config names, wired by the entry point. */
  createRecords: CreateRecords
  /** The telemetry adapter the project's config names, wired by the entry point. */
  createTelemetry: CreateTelemetry
  findStranded: FindStranded
  /** The tracker adapter the project's config names, wired by the entry point. */
  createTracker: CreateTracker
  /** Where the run's progress goes, one line at a time. */
  log: (line: string) => void
  /**
   * The project's interactive upstream steps are done: a human ran them, and their documents are committed.
   * The run reports them completed instead of waiting.
   */
  upstreamDone: boolean
  checked: boolean
  /** Print each step's handoff under its result line. The trace has it either way. */
  handoffs: boolean
  /** Push the reference template over a missing or mismatched Coder template without asking. */
  yes: boolean
  /**
   * The flags that resume this run, as its command line gave them, but its feature: the stall message's commands
   * repeat them.
   */
  resumeFlags: string[]
  /** Asks a yes or no question at the terminal. Undefined without a TTY. */
  ask?: ((question: string) => Promise<boolean>) | undefined
  /** Asks for a line at the terminal, such as a token to paste. Undefined without a TTY. */
  prompt?: ((question: string) => Promise<string>) | undefined
  choose?: Choose | undefined
  restartAttached?: boolean | undefined
  freshTicket?: TicketId | undefined
}

export interface RunReport {
  status: 'done' | 'stalled'
  /** Where each pipeline actor stopped, when the run stalled. */
  waiting: string[]
}

/**
 * Runs one feature through the project's pipeline (ADR-0005): each step is a session of the project's
 * harness, on the project's runner. A feature that has a record is refused, unless `fresh` clears it first
 * (IDR records-and-resume).
 */
export async function run(options: RunOptions & { fresh: boolean }): Promise<RunReport> {
  if (options.fresh && options.freshTicket !== undefined) {
    return resume(options)
  }
  const project = await openProject(options)
  const { feature, ...fromIssue } = await resolveFeature(options.feature, project.tracker)
  const chosen = chosenPipeline(project.config, options.pipeline)
  return whileTaken(featureLock(project, feature), {
    refused: heldBy(feature),
    work: () => startRun(options, { project, feature, fromIssue, chosen }),
  })
}

async function startRun(
  options: RunOptions & { fresh: boolean },
  {
    project,
    feature,
    fromIssue,
    chosen,
  }: {
    project: Project
    feature: FeatureName
    fromIssue: Omit<Awaited<ReturnType<typeof resolveFeature>>, 'feature'>
    chosen: ReturnType<typeof chosenPipeline>
  },
): Promise<RunReport> {
  return open(options, {
    project,
    command: 'run',
    feature,
    work: async (session) => {
      const { runner } = session
      if (fromIssue.trackerKey !== undefined) {
        await refuseTrackedKey(session.records, {
          feature,
          trackerKey: fromIssue.trackerKey,
          warn: session.warn,
        })
      }
      await clearRecords(session, {
        feature,
        baseBranch: chosen.pipeline.baseBranch,
        fresh: options.fresh,
        say: session.say,
      })
      // A feature branch named by an earlier run keeps its name: its pull requests target it (ADR-0029).
      const slug = await runner.featureSlug(feature)
      session.runsPipeline(chosen.name)
      const started = await startFeature({
        feature,
        naming: project.naming,
        ...chosen,
        slug,
        ...fromIssue,
        factory: await factoryVersion(project.root),
        runner,
        track: session.tracking({ feature, trackerKey: fromIssue.trackerKey }),
        append: session.append,
        inspect: session.inspect,
        onCrash: session.onCrash,
      })
      session.trace({
        type: 'run.pipeline',
        pipelineName: started.name,
        pipeline: started.pipeline,
        harness: project.config.harness,
        branches: project.config.branches,
      })
      return drive(started, { session, options: { ...options, feature }, inbox: inboxOf(project, feature) })
    },
  })
}
