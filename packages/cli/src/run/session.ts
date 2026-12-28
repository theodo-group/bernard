import { dirname, join, relative } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import { namingOf } from '@bernard/orchestrator/feature/branch'
import { type Holder, lockOf } from '#cli/processes/lock.ts'
import { RecordError } from '#cli/records/records.ts'
import type { CreateRunHost, RunHost, RunSession, RunSessionStart, RunStart } from '#cli/runners/run-host.ts'
import { progressLogOf } from '#cli/telemetry.ts'

export function runSessionOf(
  config: FactoryConfig,
  { root, host, feature }: { root: string; host: RunHost; feature: FeatureName },
): RunSession {
  const log = relative(root, progressLogOf(config, { root, feature }))
  return {
    host,
    feature,
    log,
    pid: join(dirname(log), 'run-session.pid'),
    exit: join(dirname(log), 'run-session.exit'),
    lock: lockOf({ root: '', scratch: config.paths.scratch }, feature),
    forwarding: join(config.paths.scratch, 'run-sessions'),
  }
}

export function startRunSession(session: RunSession, start: RunStart): Promise<RunSessionStart> {
  return session.host.startRun(session, start)
}

export function attach(session: RunSession, follow: { write: (chunk: string) => void }): Promise<number> {
  return session.host.attach(session, follow)
}

export async function hostedRunSession(
  feature: FeatureName,
  {
    root,
    config,
    env,
    createRunHost,
  }: { root: string; config: FactoryConfig; env: Record<string, string | undefined>; createRunHost: CreateRunHost },
): Promise<RunSession | undefined> {
  let host: RunHost
  try {
    host = await createRunHost(config.adapters.runner, {
      purpose: 'follow',
      root,
      feature,
      baseBranch: undefined,
      naming: namingOf(config),
      bernard: [],
      env,
      say: () => undefined,
    })
  } catch (error) {
    if (error instanceof RecordError) {
      return undefined
    }
    throw error
  }
  return runSessionOf(config, { root, host, feature })
}

/** The process the feature's run session drives it from, or undefined when no run session of it is live. */
export async function runSessionDriver(
  feature: FeatureName,
  options: Parameters<typeof hostedRunSession>[1],
): Promise<Holder | undefined> {
  const session = await hostedRunSession(feature, options)
  return session === undefined ? undefined : session.host.driver(session)
}
