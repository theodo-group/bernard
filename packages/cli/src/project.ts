import { join, resolve } from 'node:path'
import { type FactoryConfig, resolvePipeline } from '@bernard/contracts/config'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import type { Tracker } from '@bernard/contracts/tracker'
import { namingOf } from '@bernard/orchestrator/feature/branch'
import { ConfigError, loadConfig } from './config.ts'
import { lockOf } from './processes/lock.ts'
import type { RunOptions } from './run/run.ts'

export interface Project {
  root: string
  config: FactoryConfig
  naming: BranchNaming
  tracker: Tracker | undefined
}

/**
 * The project's config, and its tracker checked against its workflow. Both come before anything else: a missing
 * variable or a wrong status is a config error, raised before the run records or traces anything.
 */
export async function openProject(
  options: Pick<RunOptions, 'cwd' | 'env' | 'createTracker'> & Partial<Pick<RunOptions, 'checked'>>,
): Promise<Project> {
  const root = resolve(options.cwd)
  const config = await loadConfig(join(root, '.factory'), options.env)
  if (config.harness === 'pi') {
    throw new ConfigError('bernard run has no Pi driver yet')
  }
  const tracker = await options.createTracker(config.adapters.tracker, options.env)
  if (tracker !== undefined && options.checked !== true) {
    await tracker.checkStatuses()
  }
  return { root, config, naming: namingOf(config), tracker }
}

export function chosenPipeline(
  config: FactoryConfig,
  pipeline: string | undefined,
): Exclude<ReturnType<typeof resolvePipeline>, { error: string }> {
  const chosen = resolvePipeline(config, pipeline)
  if ('error' in chosen) {
    throw new ConfigError(chosen.error)
  }
  return chosen
}

export function featureLock({ root, config }: Pick<Project, 'root' | 'config'>, feature: FeatureName): string {
  return lockOf({ root, scratch: config.paths.scratch }, feature)
}
