import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import { harnessOf, runSessionHarness } from '#cli/credentials/harness.ts'
import { FeatureHeldError, heldBy, holderOf } from '#cli/processes/lock.ts'
import { chosenPipeline, featureLock, openProject } from '#cli/project.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import type { RunOptions } from '#cli/run/run.ts'
import { runSessionOf } from '#cli/run/session.ts'
import type { CreateRunHost, RunSession } from '#cli/runners/run-host.ts'
import type { CheckRunner } from '#cli/runners/runner.ts'
import type { LaunchSlot } from '#cli/runners/working-copy/launch-queue.ts'
import { recordedStatus } from '#cli/status.ts'
import { progressLogOf } from '#cli/telemetry.ts'
import { featureId, resolveFeature } from '#cli/trackers/tracker.ts'
import { settleLeftAttempts } from './left-attempts.ts'

export interface Preflight {
  feature: FeatureName
  session: RunSession
  log: string
  credentials: Record<string, string>
  restartAttached: boolean
  slot: LaunchSlot | undefined
  maxWorkspaces: number | undefined
}

export interface LaunchOf {
  runner: FactoryConfig['adapters']['runner']
  root: string
  scratch: string
  feature: FeatureName
  stillFree: () => void
}

export async function preflight(
  options: RunOptions & {
    command: 'run' | 'resume'
    checkRunner: CheckRunner
    createRunHost: CreateRunHost
    createRecordReads: CreateRecordReads
    launchSlot?: ((launch: LaunchOf) => Promise<LaunchSlot>) | undefined
    bernard: string[]
  },
): Promise<Preflight> {
  const project = await openProject(options)
  const { root, config } = project
  const feature =
    options.command === 'run'
      ? (await resolveFeature(options.feature, project.tracker)).feature
      : featureId(options.feature, project.tracker)
  const baseBranch =
    options.command === 'run' ? chosenPipeline(config, options.pipeline).pipeline.baseBranch : undefined
  const lock = featureLock(project, feature)
  const stillFree = () => {
    const held = holderOf(lock)
    if (held !== undefined) {
      throw new FeatureHeldError(heldBy(feature)(held))
    }
  }
  stillFree()
  await options.checkRunner(config.adapters.runner, {
    checkout: { root, scratch: config.paths.scratch },
    setup: { yes: options.yes, ask: options.ask, choose: options.choose, env: options.env, say: options.log },
  })
  const slot = await options.launchSlot?.({
    runner: config.adapters.runner,
    root,
    scratch: config.paths.scratch,
    feature,
    stillFree,
  })
  try {
    const host = await options.createRunHost(config.adapters.runner, {
      purpose: 'start',
      root,
      feature,
      baseBranch,
      naming: project.naming,
      bernard: options.bernard,
      env: options.env,
      say: options.log,
    })
    const sessionHarness = runSessionHarness(config)
    if (sessionHarness !== config.harness) {
      options.log(`${host.where} has no local config: its sessions run on the team's harness, ${sessionHarness}`)
    }
    const harness = await harnessOf({ ...config, harness: sessionHarness }, { options, log: options.log })
    const status =
      options.command === 'resume' || options.freshTicket !== undefined
        ? await recordedStatus({ cwd: root, feature, createRecordReads: options.createRecordReads, env: options.env })
        : undefined
    const shouldRestartAttached =
      status === undefined ? false : await settleLeftAttempts(options, { project, view: status.view, say: options.log })
    return {
      slot,
      maxWorkspaces: config.adapters.runner?.maxWorkspaces,
      feature,
      session: runSessionOf(config, { root, host, feature }),
      log: progressLogOf(config, { root, feature }),
      credentials: Object.fromEntries(harness.secrets.map(({ name, value }) => [name, value])),
      restartAttached: shouldRestartAttached,
    }
  } catch (error) {
    slot?.release()
    throw error
  }
}
