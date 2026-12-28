import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { DrivenFeature } from '@bernard/telemetry/runs/summary'
import type { Actions, StopResult } from '@bernard/viewer/shared/actions'
import { type Holder, HolderUnknownError, heldFeatures, lockOf, stopHolder } from '#cli/processes/lock.ts'
import { hostedRunSession, runSessionDriver } from '#cli/run/session.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'

const RUN_HOST_ANSWER_MS = 10_000

interface ViewerDriversOptions {
  root: string
  env: Record<string, string | undefined>
  createRunHost: CreateRunHost
  now: () => number
}

export function viewerDrivers(
  config: FactoryConfig,
  { root, env, createRunHost, now }: ViewerDriversOptions,
): Pick<Actions, 'driven' | 'stop'> {
  const hosted = { root, config, env, createRunHost }
  const asked = new Map<FeatureName, { at: number; known: Holder | undefined; pending: boolean }>()
  const runHostDriver = async (feature: FeatureName): Promise<Holder | undefined> => {
    const entry = asked.get(feature)
    if (entry !== undefined && (entry.pending || now() - entry.at < RUN_HOST_ANSWER_MS)) {
      return entry.known
    }
    const refresh = runSessionDriver(feature, hosted)
      .catch(() => undefined)
      .then((known) => {
        asked.set(feature, { at: now(), known, pending: false })
        return known
      })
    asked.set(feature, { at: entry?.at ?? now(), known: entry?.known, pending: true })
    return entry === undefined ? refresh : entry.known
  }

  const driven = async (open: FeatureName[]): Promise<DrivenFeature[]> => {
    const local = heldFeatures(root, config.paths.scratch)
    const held = new Set<string>(local.map(({ feature }) => feature))
    const onRunHost = await Promise.all(
      [...new Set(open)]
        .filter((feature) => !held.has(feature))
        .map(async (feature) => {
          const driver = await runHostDriver(feature)
          return driver === undefined ? [] : [{ feature, driver, inbox: false }]
        }),
    )
    return [...local.map((held) => ({ ...held, inbox: true })), ...onRunHost.flat()]
  }

  const stopRunSession = async (feature: FeatureName) => {
    const session = await hostedRunSession(feature, hosted)
    return session === undefined ? undefined : session.host.stop(session)
  }

  const stop = async ({ feature }: { feature: FeatureName }): Promise<StopResult> => {
    try {
      const stopped =
        stopHolder(lockOf({ root, scratch: config.paths.scratch }, feature)) ?? (await stopRunSession(feature))
      asked.delete(feature)
      return stopped === undefined
        ? { refused: `no process drives feature ${feature}: its run ended or stopped`, why: 'idle' }
        : { stopped: feature, pid: stopped.pid }
    } catch (error) {
      if (error instanceof HolderUnknownError) {
        return { refused: error.message, why: 'unknown' }
      }
      throw error
    }
  }

  return { driven, stop }
}
