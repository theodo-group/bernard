import type { FeatureName } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import type { Tracker } from '@bernard/contracts/tracker'
import type { AppendRecord, CrashListener, TrackLive } from '@bernard/orchestrator/ports'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import type { InspectionEvent } from 'xstate'
import { dropLeftovers, inboxOf } from '#cli/answers/inbox.ts'
import { startedByOf } from '#cli/author.ts'
import { factorySecrets, harnessOf, sessionless } from '#cli/credentials/harness.ts'
import { launcher } from '#cli/overlay/prompts.ts'
import { trapSignals } from '#cli/processes/trap-signals.ts'
import type { Project } from '#cli/project.ts'
import type { RecordsPort } from '#cli/records/port.ts'
import { archiver, closeTelemetry, endingTrace } from '#cli/run/end.ts'
import { pipelineInspector } from '#cli/run/inspector.ts'
import type { RunOptions } from '#cli/run/run.ts'
import { attemptKey, serialize } from '#cli/run/trace.ts'
import { withTicketStepHandoffs } from '#cli/runners/handoffs/ticket-step-handoffs.ts'
import { withTicketsHandoff } from '#cli/runners/handoffs/tickets-handoff.ts'
import { leftOnFatal } from '#cli/runners/left-on-fatal.ts'
import { ReportedCrash, type RunnerEvent, withHandoffs } from '#cli/runners/runner.ts'
import { tracked } from '#cli/runners/tracked.ts'
import { createSecrets } from '#cli/secrets.ts'
import { startRunWriter } from '#cli/telemetry.ts'
import { reportTo, trackTickets } from '#cli/trackers/track.ts'
import { withTrackerKeys } from '#cli/trackers/tracker.ts'
import { appendThroughRecords } from './append-record.ts'
import { progressLine } from './progress.ts'

export type SessionOptions = Pick<
  RunOptions,
  | 'cwd'
  | 'feature'
  | 'env'
  | 'adapterEnvs'
  | 'createRunner'
  | 'createRecords'
  | 'createTelemetry'
  | 'createTracker'
  | 'log'
  | 'yes'
  | 'ask'
  | 'resumeFlags'
  | 'choose'
> &
  Partial<Pick<RunOptions, 'model' | 'prompt' | 'handoffs' | 'checked'>>

export interface Session {
  runner: ReturnType<typeof tracked>
  /** The project's tracker, checked against its workflow, when its config names one. */
  tracker: Tracker | undefined
  /** The records port: its pushes settle before the run ends. */
  records: RecordsPort
  createsIssues: boolean
  tracking: (feature: { feature: FeatureName; trackerKey: string | undefined }) => TrackLive | undefined
  append: AppendRecord
  inspect: (event: InspectionEvent) => void
  onCrash: CrashListener
  trace: (event: TraceEntry) => void
  say: (line: string) => void
  /** Says a problem the run goes on through, and traces it. */
  warn: (line: string) => void
  telemetry: RunWriter
  /** The error that stopped the run, once one did. */
  fatal: () => Error | undefined
  runsPipeline: (name: string) => void
  /**
   * Archives the run's trace where it outlives its host, once, after the run's end: it does nothing before the run
   * wrote one. Resolves true once archived. A failure is said and traced as a warning, and never thrown.
   */
  archive: () => Promise<boolean>
}

/**
 * The run's telemetry, then the work on its session, and the end of what it exports: the writer closes once the run
 * has written its last line, and a signal or a crash, before or while the pipeline drives, ends the spans still open
 * first. The exit code is the run's own, whether or not the backend answered.
 */
export async function open<T>(
  options: SessionOptions,
  {
    project,
    sessions = true,
    spans = true,
    command,
    feature,
    work,
  }: {
    project: Project
    sessions?: boolean
    spans?: boolean
    command: RunIdentity['command']
    feature: FeatureName
    work: (session: Session) => Promise<T>
  },
): Promise<T> {
  const { root, config } = project
  const say = (line: string) => options.log(`[${new Date().toLocaleTimeString('fr-FR')}] ${line}`)
  const identity: RunIdentity = {
    feature,
    command,
    pid: process.pid,
    startedAt: new Date().toISOString(),
    startedBy: await startedByOf(root, options.env),
  }
  const { writer: telemetry, builder } = spans
    ? await startRunWriter(config, { root, env: options.env, say, identity, createTelemetry: options.createTelemetry })
    : { writer: options.createTelemetry(config, root).start(identity), builder: undefined }
  if (command === 'run') {
    say(`feature ${feature}: run ${telemetry.run} started, in ${telemetry.location}`)
  } else if (command === 'resume') {
    say(`feature ${feature}: run ${telemetry.run} resumed from its records, in ${telemetry.location}`)
  }
  const close = () => closeTelemetry(telemetry, say)
  const { trace, ended } = endingTrace(telemetry, say)
  const end = (status: 'failed' | 'interrupted', error?: string) => {
    if (!ended()) {
      trace({ type: 'run.end', status, waiting: [], done: [], ...(error !== undefined && { error }) })
    }
    builder?.end(status)
  }
  let session: Session | undefined
  let archive: (() => Promise<boolean>) | undefined
  const parkWorkingCopies = async (archived: boolean) => {
    if (command === 'block') {
      return
    }
    await session?.runner
      .parkFeature(feature, { archived })
      .catch((error: unknown) => say(`stop of the feature's working copies failed: ${error}`))
  }
  const release =
    sessions || builder !== undefined
      ? trapSignals({
          interrupt: () => {
            end('interrupted')
            dropLeftovers({ folder: inboxOf(project, feature), taking: new Set() }, say)
          },
          archive: async () => archive?.(),
          park: parkWorkingCopies,
          close,
          stop: () => session?.runner.stopAttached(),
        })
      : () => undefined
  try {
    session = await assemble(options, {
      project,
      sessions,
      telemetry,
      trace: { trace, ended },
      say,
      armed: (archiver) => {
        archive = archiver
      },
    })
    const result = await work(session)
    await close()
    return result
  } catch (error) {
    end('failed', error instanceof Error ? error.message : String(error))
    await parkWorkingCopies((await archive?.()) ?? false)
    await close()
    throw error
  } finally {
    release()
  }
}

/** The project's runner, and what a run and a resumed run share. */
async function assemble(
  options: SessionOptions,
  {
    project: { root, config, naming, tracker },
    sessions,
    telemetry,
    trace: { trace, ended: hasEnded },
    say,
    armed,
  }: {
    project: Project
    sessions: boolean
    telemetry: RunWriter
    trace: ReturnType<typeof endingTrace>
    say: (line: string) => void
    armed: (archive: () => Promise<boolean>) => void
  },
): Promise<Session> {
  const warn = (line: string) => {
    trace({ type: 'warning', message: line })
    say(line)
  }
  const armedWith = (guard: ReturnType<typeof createSecrets>) => {
    const archive = archiver(telemetry, { guard, ended: hasEnded, config: config.adapters.telemetry, warn })
    armed(archive)
    return archive
  }
  // Warning: armed before the harness's login too, so that a run that fails there is archived.
  armedWith(createSecrets(factorySecrets(options)))
  const harness = sessions ? await harnessOf(config, { options, log: say }) : { driver: sessionless, secrets: [] }
  const { launchOf, runsPipeline } = launcher(config)

  let fatal: Error | undefined
  const secrets = createSecrets([...harness.secrets, ...factorySecrets(options)])
  const archive = armedWith(secrets)
  const onFatal = (error: Error) => {
    fatal ??= error
  }
  const ended = new Set<string>()
  const { scratch, features } = config.paths
  const records = options.createRecords(config.adapters.records, {
    root,
    scratch,
    features,
    secrets,
    env: options.env,
    onFatal,
  })
  const counted = tracked(
    withTrackerKeys(
      withTicketStepHandoffs(
        withTicketsHandoff(
          withHandoffs(
            options.createRunner(config.adapters.runner, {
              context: {
                naming,
                driver: harness.driver,
                launchOf,
                telemetry,
                features,
                root,
                scratch,
                env: options.env,
                secrets,
                onEvent: (event) => {
                  if (event.type === 'step.end') {
                    ended.add(attemptKey(event.request))
                  }
                  trace(serialize(event))
                  if (!('workId' in event)) {
                    say(progressLine(event, options.handoffs ?? false))
                  }
                },
                onFatal,
              },
              setup: { yes: options.yes, ask: options.ask, choose: options.choose, env: options.env, say },
            }),
            config.paths.features,
          ),
          { features: config.paths.features, records },
        ),
        { features: config.paths.features, records },
      ),
      { tracker, records, warn },
    ),
  )
  const runner = leftOnFatal(counted, () => fatal)
  await runner.prepare({ checked: options.checked ?? false })
  const create = tracker === undefined ? undefined : config.adapters.tracker?.create
  // A record that cannot be written stops the run (IDR records-and-resume).
  const append = runner.counted(appendThroughRecords({ runner, records, features: config.paths.features, warn }))

  return {
    runner,
    tracker,
    records,
    createsIssues: create !== undefined,
    tracking: ({ feature, trackerKey }) =>
      create === undefined || tracker === undefined
        ? undefined
        : trackTickets(tracker, {
            feature,
            trackerKey,
            readTicketFile: runner.readTicketFile,
            report: reportTo({ trace, say, warn }),
          }),
    append,
    inspect: pipelineInspector(telemetry, { trace, say, warn }),
    trace,
    say,
    warn,
    telemetry,
    archive,
    onCrash: (request, error) => {
      if (error instanceof ReportedCrash) {
        return
      }
      const event: RunnerEvent = ended.has(attemptKey(request))
        ? {
            type: 'warning',
            message: `${request.ticket === undefined ? 'feature' : `ticket ${request.ticket}`}: ${request.step} #${request.attempt} crashed after its runner reported it: ${error.message}`,
          }
        : { type: 'step.end', request, error: error.message }
      trace(serialize(event))
      say(progressLine(event, false))
    },
    fatal: () => fatal,
    runsPipeline,
  }
}
