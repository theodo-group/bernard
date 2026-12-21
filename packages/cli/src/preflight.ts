import type { FeatureName } from '@bernard/contracts/ids'
import { harnessOf, runSessionHarness } from './harness.ts'
import { settleLeftAttempts } from './left-attempts.ts'
import { FeatureHeldError, heldBy, holderOf } from './lock.ts'
import { chosenPipeline, featureLock, openProject } from './project.ts'
import type { CreateRecordReads } from './records/port.ts'
import type { RunOptions } from './run/run.ts'
import { runSessionOf } from './run/session.ts'
import type { CreateRunHost, RunSession } from './runners/run-host.ts'
import type { CheckRunner } from './runners/runner.ts'
import { recordedStatus } from './status.ts'
import { progressLogOf } from './telemetry.ts'
import { featureId, resolveFeature } from './trackers/tracker.ts'

export interface Preflight {
  feature: FeatureName
  session: RunSession
  log: string
  credentials: Record<string, string>
  restartAttached: boolean
}

export async function preflight(
  options: RunOptions & {
    command: 'run' | 'resume'
    checkRunner: CheckRunner
    createRunHost: CreateRunHost
    createRecordReads: CreateRecordReads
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
  const held = holderOf(lock)
  if (held !== undefined) {
    throw new FeatureHeldError(heldBy(feature)(held))
  }
  await options.checkRunner(config.adapters.runner, {
    checkout: { root, scratch: config.paths.scratch },
    setup: { yes: options.yes, ask: options.ask, choose: options.choose, env: options.env, say: options.log },
  })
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
  const restart =
    status === undefined ? false : await settleLeftAttempts(options, { project, view: status.view, say: options.log })
  return {
    feature,
    session: runSessionOf(config, { root, host, feature }),
    log: progressLogOf(config, { root, feature }),
    credentials: Object.fromEntries(harness.secrets.map(({ name, value }) => [name, value])),
    restartAttached: restart,
  }
}
