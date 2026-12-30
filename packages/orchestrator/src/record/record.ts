import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import { type Actor, createActor, type InspectionEvent } from 'xstate'
import { createFeatureMachine, FEATURE_ACTOR_ID } from '#orchestrator/feature/feature.ts'
import { type FeatureCommand, sendCommand } from '#orchestrator/feature/feature-command.ts'
import {
  type AppendRecord,
  type CrashListener,
  ReplayedCrash,
  type StepRecorder,
  type StepRunner,
  type TrackLive,
} from '#orchestrator/ports.ts'
import { checkStep, runStep } from '#orchestrator/session/live-step.ts'
import type { ScopeVerdict } from '#orchestrator/step/step.ts'
import { describeLine, type RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, replayKey, takeLine, waitsForEvent } from './lines.ts'
import { type Records, type Start, startOf } from './records.ts'
import { attemptKey, FEATURE, nameOf, parked, type RecordReplay, recordReplay, type StepAt } from './replay.ts'
import { replayedEvents } from './replayed-events.ts'
import { trackRecorder } from './track-recorder.ts'

export class RecordDivergence extends Error {
  readonly record: string
  readonly line: number
  readonly remove: boolean

  constructor(message: string, fix: { record: string; line: number; remove: boolean }) {
    super(message)
    this.record = fix.record
    this.line = fix.line
    this.remove = fix.remove
  }
}

export interface FeatureRun {
  /** The name of the pipeline the feature runs on, as the config declares it, kept in the record (IDR pipeline-graph). */
  name: string
  /** The pipeline the feature runs on: the one it started with. */
  pipeline: Pipeline
  /** The feature's actor, not started yet. */
  actor: Actor<ReturnType<typeof createFeatureMachine>>
  /** Records the event in its owner's record, then sends it. Refused while that record is still replayed. */
  send: (command: FeatureCommand) => Promise<void>
  land: (ticket: TicketId) => Promise<void>
  /** The records that still have lines to replay: `feature`, or a ticket's id. */
  replaying: () => string[]
  linesToReplay: () => number
  settling: () => string[]
  /** Why the replay stopped the run: a record that does not match the machines. */
  divergence: () => Error | undefined
  /** Settles once every line sent so far to a record, or to all of them, is committed. */
  settled: (record?: string) => Promise<void>
}

export interface LaunchOptions {
  feature: FeatureName
  naming: BranchNaming
  runner: StepRunner
  append: AppendRecord
  inspect?: (event: InspectionEvent) => void
  onCrash?: CrashListener
  track?: TrackLive | undefined
}

/**
 * Starts a feature on a fresh record: its first line is the pipeline and its name, and `slug`, the one of a feature branch
 * named before the run. The branch keeps that name: the slugs its steps return are ignored (IDR branches-and-pull-requests). A feature
 * started from a tracker issue keeps its key and its input there too.
 */
export async function startFeature(
  options: LaunchOptions & {
    name: string
    pipeline: Pipeline
    slug?: string | undefined
    trackerKey?: string | undefined
    input?: string | undefined
    factory?: FactoryVersion | undefined
  },
): Promise<FeatureRun> {
  const start: Start = {
    name: options.name,
    pipeline: options.pipeline,
    ...(options.slug !== undefined && { slug: options.slug }),
    ...(options.trackerKey !== undefined && { trackerKey: options.trackerKey }),
    ...(options.input !== undefined && { input: options.input }),
    ...(options.factory !== undefined && { factory: options.factory }),
  }
  await options.append({ feature: options.feature }, { kind: 'start', ...start })
  return launch(options, { start, records: undefined })
}

/**
 * Resumes a feature from its records, on the pipeline it started with: fresh machines replay every line, then
 * carry on (IDR records-and-resume). A step the record leaves without a result was running when the run stopped: the runner
 * rejoins it, and its result is recorded. One the runner cannot rejoin is recorded as a crash, and runs again (IDR runner).
 */
export function resumeFeature(options: LaunchOptions & { records: Records }): FeatureRun {
  return launch(options, { start: startOf(options.feature, options.records), records: options.records })
}

export async function replayed(run: Pick<FeatureRun, 'replaying' | 'linesToReplay' | 'divergence'>): Promise<void> {
  let left = run.linesToReplay()
  for (let still = 0; still < 1000 && left > 0 && run.divergence() === undefined; ) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    const now = run.linesToReplay()
    still = now < left ? 0 : still + 1
    left = now
  }
  const divergence = run.divergence()
  if (divergence !== undefined) {
    throw divergence
  }
  if (run.replaying().length > 0) {
    throw new Error(`records not replayed to the end: ${run.replaying().join(', ')}`)
  }
}

export function launch(
  options: LaunchOptions,
  {
    start,
    records,
    observing = false,
    createsIssues = false,
  }: { start: Start; records: Records | undefined; observing?: boolean; createsIssues?: boolean },
): FeatureRun {
  const { feature } = options
  const { name: pipelineName, pipeline, factory: _factory, ...input } = start
  const replay = recordReplay(records, { feature, pipeline, observing, append: options.append, actor: () => actor })
  const inspectReplay = replayedEvents(replay)
  const actor = createActor(
    createFeatureMachine(pipeline, {
      runner: options.runner,
      recorder: stepRecorder(replay),
      onCrash: options.onCrash,
      tracks: trackRecorder(replay, { live: options.track, createsIssues }),
    }),
    {
      id: FEATURE_ACTOR_ID,
      input: { feature, pipeline, naming: options.naming, ...input },
      inspect: (event) => {
        options.inspect?.(event)
        inspectReplay(event)
      },
    },
  )

  return {
    name: pipelineName,
    pipeline,
    actor,
    send: (command) => sendCommand(replay, command),
    async land(ticket) {
      const pending = replay.queue(FEATURE).some((line) => line.kind === 'landed' && line.ticket === ticket)
      if (pending || actor.getSnapshot().context.landed.includes(ticket)) {
        return
      }
      const written = replay.append(FEATURE, { kind: 'landed', ticket })
      actor.send({ type: 'ticket.landed', ticket })
      await written
    },
    replaying: () => [...replay.queues].filter(([, lines]) => lines.length > 0).map(([name]) => name),
    linesToReplay: () => [...replay.queues.values()].reduce((total, lines) => total + lines.length, 0),
    settling: () => [...replay.settling],
    divergence: () => replay.divergence,
    settled: async (record) => {
      await Promise.all(record === undefined ? [...replay.chains.values()] : [replay.chains.get(record)])
    },
  }
}

function stepRecorder(replay: RecordReplay): StepRecorder {
  return {
    replaying: (request) => replay.observing || replay.queue(nameOf(request.ticket)).length > 0,
    async run(request, { live: runLive, rejoin, ...options }) {
      const name = nameOf(request.ticket)
      const at = { step: request.step, attempt: request.attempt }
      while (waitsForEvent(replay.queue(name), { at, request, kinds: ['result', 'crash'] })) {
        await replay.eventTaken(name)
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(replay.queue(name), { at, request, kinds: ['result', 'crash'] })
      // A block or a fresh start interrupted the step: it has no result, and the machine takes that event next.
      if (interruptedByBlockOrFresh(replay.queue(name), { at, request })) {
        return parked()
      }
      if (next !== undefined) {
        return replayStep(replay, { name, at, next })
      }
      if (replay.observing) {
        return parked()
      }
      const key = replayKey(request, name)
      const stopped = !replay.progressed && !replay.live.has(key)
      replay.live.add(key)
      return runStep(replay, { name, at, work: stopped ? rejoin : runLive, signal: options?.signal })
    },
    async check(request, { live: runLive, ...options }) {
      const name = nameOf(request.ticket)
      const at = { step: request.step, attempt: request.attempt }
      while (waitsForEvent(replay.queue(name), { at, request, kinds: ['scope'] })) {
        await replay.eventTaken(name)
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(replay.queue(name), { at, request, kinds: ['scope'] })
      if (interruptedByBlockOrFresh(replay.queue(name), { at, request })) {
        return parked()
      }
      if (next !== undefined) {
        return replayScope(replay, { name, at, next })
      }
      if (replay.observing) {
        return parked()
      }
      replay.live.add(replayKey(request, name))
      return checkStep(replay, { name, at, check: runLive, signal: options?.signal })
    },
  }
}

interface Replayed {
  name: string
  at: StepAt
  next: RecordLine
}

function replayStep(replay: RecordReplay, { name, at, next }: Replayed) {
  if ((next.kind === 'result' || next.kind === 'crash') && next.step === at.step && next.attempt === at.attempt) {
    takeLine(replay.queue(name), next)
    if (next.kind === 'result') {
      replay.replayedResults.set(attemptKey(name, next), replay.lineNumbers.get(next) ?? 0)
    }
    if (next.kind === 'crash') {
      throw new ReplayedCrash(next.error)
    }
    return {
      ...next.outcome,
      ...(next.scopeCheck !== undefined && { scopeCheck: next.scopeCheck }),
    }
  }
  throw divergedFromStep(replay, { name, at, next })
}

function divergedFromStep(replay: RecordReplay, { name, at, next }: Replayed) {
  const line = replay.lineNumbers.get(next) ?? 0
  const holds = `the record of ${name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine runs ${at.step} #${at.attempt}`
  const settled =
    next.kind === 'result' || next.kind === 'crash'
      ? {
          step: next.step,
          attempt: next.attempt,
          line: replay.replayedResults.get(attemptKey(name, next)),
        }
      : undefined
  return replay.diverge(
    settled?.line === undefined
      ? new RecordDivergence(holds, { record: name, line, remove: false })
      : new RecordDivergence(
          `${holds}, and its line ${settled.line} already holds the result of ${settled.step} #${settled.attempt}: a resume that had not read line ${settled.line} ran the step again`,
          { record: name, line: settled.line, remove: true },
        ),
  )
}

function replayScope(replay: RecordReplay, { name, at, next }: Replayed): ScopeVerdict {
  if (next.kind === 'scope' && next.step === at.step && next.attempt === at.attempt) {
    takeLine(replay.queue(name), next)
    if (next.error !== undefined) {
      throw new Error(next.error)
    }
    return next.outcome ?? { restart: true }
  }
  if (next.kind === 'result' && next.step === at.step && next.attempt > at.attempt) {
    return { restart: true }
  }
  const line = replay.lineNumbers.get(next) ?? 0
  throw replay.diverge(
    new RecordDivergence(
      `the record of ${name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine checks the write scope of ${at.step} #${at.attempt}`,
      { record: name, line, remove: false },
    ),
  )
}
