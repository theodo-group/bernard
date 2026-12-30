import { ActorId } from '@bernard/contracts/actor-id'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import { FeatureRun, type LaunchOptions } from '#orchestrator/feature/feature-run.ts'
import { type Records, type Start, startOf } from './records.ts'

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
  return new FeatureRun(options, { start, records: undefined })
}

/**
 * Resumes a feature from its records, on the pipeline it started with: fresh machines replay every line, then
 * carry on (IDR records-and-resume). A step the record leaves without a result was running when the run stopped: the runner
 * rejoins it, and its result is recorded. One the runner cannot rejoin is recorded as a crash, and runs again (IDR runner).
 */
export function resumeFeature(options: LaunchOptions & { records: Records }): FeatureRun {
  return new FeatureRun(options, { start: startOf(options.feature, options.records), records: options.records })
}
