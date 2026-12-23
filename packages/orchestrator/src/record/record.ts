import { ActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import { createActor, type InspectionEvent } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import type { AppendRecord, CrashListener, StepRunner, TrackLive } from '#orchestrator/ports.ts'
import { type Records, type Start, startOf } from './records.ts'
import { replayedEvents } from './replayed-events.ts'
import { stepRecorder } from './step-recorder.ts'
import { trackRecorder } from './track-recorder.ts'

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
  await options.append(new ActorId(options.feature), { kind: 'start', ...start })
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

export async function replayed(run: FeatureRun): Promise<void> {
  for (let tick = 0; tick < 1000 && run.replaying().length > 0 && run.divergence() === undefined; tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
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
  const actorId = new ActorId(options.feature)
  const { name: _name, pipeline, factory: _factory, ...input } = start
  return new FeatureRun({ actorId, start, records, observing, append: options.append }, (run) => {
    const inspectReplay = replayedEvents(run)
    return createActor(
      createFeatureMachine(pipeline, {
        runner: options.runner,
        recorder: stepRecorder(run),
        onCrash: options.onCrash,
        tracks: trackRecorder(run, { live: options.track, createsIssues }),
      }),
      {
        id: actorId.machineId,
        input: { actorId, pipeline, naming: options.naming, ...input },
        inspect: (event) => {
          options.inspect?.(event)
          inspectReplay(event)
        },
      },
    )
  })
}
