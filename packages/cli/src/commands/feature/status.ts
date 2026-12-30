import { join, resolve } from 'node:path'
import type { FeatureName } from '@bernard/contracts/ids'
import { namingOf } from '@bernard/orchestrator/feature/branch'
import { workspaceQueueOf } from '@bernard/telemetry/runs/workspace-queue'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { loadConfig } from '#cli/config.ts'
import { PastRecordError } from '#cli/records/records.ts'
import { attach, runSessionDriver, runSessionOf } from '#cli/run/session.ts'
import {
  drivenFeatures,
  type FeatureStatus,
  featureDetail,
  featureLines,
  featureStatus,
  featureStatuses,
  pastFeature,
  pastLines,
  recordlessLines,
  unreadableLines,
  withRunSessions,
  withWorkspaceQueues,
} from '#cli/status.ts'
import { interactive } from '#cli/terminal/pick.ts'
import { pickDriven, pickStatus } from './feature-picks.ts'

export async function runAttach({ cwd, wiring }: Cli, given: FeatureName | undefined) {
  const feature = given ?? (interactive() ? await pickDriven(cwd) : usage('bernard attach needs a feature'))
  const root = resolve(cwd)
  const config = await loadConfig(join(root, '.factory'))
  const host = await wiring.createRunHost(config.adapters.runner, {
    purpose: 'follow',
    root,
    feature,
    baseBranch: undefined,
    naming: namingOf(config),
    bernard: [process.execPath, ...process.execArgv, process.argv[1] ?? ''],
    env: process.env,
    say: (line) => console.log(line),
  })
  const code = await attach(runSessionOf(config, { root, host, feature }), {
    write: (chunk) => process.stdout.write(chunk),
  })
  process.exit(code)
}

async function withLiveState({ cwd, wiring }: Cli, statuses: FeatureStatus[]) {
  const root = resolve(cwd)
  const config = await loadConfig(join(root, '.factory'))
  const telemetry = wiring.createTelemetry(config, root)
  return withRunSessions(
    await withWorkspaceQueues(statuses, (feature, { pid }) => workspaceQueueOf(telemetry, { feature, pid })),
    (feature) => runSessionDriver(feature, { root, config, env: process.env, createRunHost: wiring.createRunHost }),
  )
}

export async function runStatus(cli: Cli, feature: FeatureName | undefined) {
  const { cwd, cwdFlags, wiring } = cli
  if (feature !== undefined) {
    const status = await featureStatus({
      cwd,
      feature,
      createRecordReads: wiring.createRecordReads,
      env: process.env,
    }).catch((error: unknown) => {
      if (error instanceof PastRecordError) {
        return pastFeature(feature, error.history)
      }
      throw error
    })
    if ('outcome' in status) {
      console.log(pastLines([status]).join('\n'))
      return
    }
    const [driven = status] = await withLiveState(cli, [status])
    console.log(featureDetail(driven, cwdFlags).join('\n'))
    return
  }
  const {
    statuses: recorded,
    past,
    unreadable,
  } = await featureStatuses({
    cwd,
    limit: 10,
    createRecordReads: wiring.createRecordReads,
    env: process.env,
  })
  const statuses = await withLiveState(cli, recorded)
  const listed = new Set([
    ...statuses.map(({ view }) => view.feature),
    ...[...past, ...unreadable].map(({ feature }) => feature),
  ])
  const headLines = [
    ...recordlessLines((await drivenFeatures(cwd)).filter(({ feature }) => !listed.has(feature))),
    ...unreadableLines(unreadable),
    ...pastLines(past),
  ]
  if (headLines.length > 0) {
    console.log(headLines.join('\n'))
  }
  if (statuses.length === 0) {
    if (headLines.length === 0) {
      console.log('No feature has a record yet: `bernard run <slug>` starts one.')
    }
    return
  }
  const lines = featureLines(statuses)
  if (!interactive()) {
    console.log(lines.join('\n'))
    return
  }
  const status = await pickStatus('Feature', { statuses, lines })
  if (status !== undefined) {
    console.log(featureDetail(status, cwdFlags).join('\n'))
  }
}
