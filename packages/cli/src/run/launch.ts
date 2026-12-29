import { authorOf, STARTED_BY } from '#cli/author.ts'
import { MAX_WORKSPACES } from '#cli/config.ts'
import { LAUNCHED_BY } from '#cli/processes/lock.ts'
import type { RunSessionStart } from '#cli/runners/run-host.ts'
import type { CreateFeatureSlot } from '#cli/runners/working-copy/feature-slot.ts'
import { type LaunchSlot, queueLaunch } from '#cli/runners/working-copy/launch-queue.ts'
import type { QueuePlace } from '#cli/runners/working-copy/workspace-slots.ts'
import type { LaunchOf, Preflight } from '#cli/session/preflight.ts'
import type { RunOptions } from './run.ts'
import { startRunSession } from './session.ts'

export class LaunchDroppedError extends Error {}

export async function queuedLaunch(
  { runner, root, scratch, feature, stillFree }: LaunchOf,
  {
    createFeatureSlot,
    env,
    onQueued,
  }: {
    createFeatureSlot: CreateFeatureSlot
    env: Record<string, string | undefined>
    onQueued: (place: QueuePlace) => void
  },
): Promise<LaunchSlot> {
  const dropped = new AbortController()
  const drop = () => dropped.abort()
  process.once('SIGINT', drop)
  process.once('SIGHUP', drop)
  try {
    return await queueLaunch(createFeatureSlot(runner, { root, scratch, feature, env }), {
      root,
      scratch,
      check: stillFree,
      signal: dropped.signal,
      onQueued,
    })
  } catch (error) {
    if (dropped.signal.aborted) {
      throw new LaunchDroppedError('launch dropped: not started')
    }
    throw error
  } finally {
    process.off('SIGINT', drop)
    process.off('SIGHUP', drop)
  }
}

export async function startedIn(
  checked: Preflight,
  {
    options,
    args,
    forwarded,
  }: { options: Pick<RunOptions, 'cwd' | 'env'>; args: string[]; forwarded: Record<string, string> },
): Promise<RunSessionStart> {
  try {
    const startedBy = await authorOf(options.cwd, options.env)
    const started = await startRunSession(checked.session, {
      args: [...args, ...(checked.restartAttached ? ['--restart-attached'] : [])],
      forwarded: {
        ...checked.credentials,
        [STARTED_BY]: startedBy,
        ...(checked.maxWorkspaces !== undefined && { [MAX_WORKSPACES]: String(checked.maxWorkspaces) }),
        ...(checked.slot !== undefined && { [LAUNCHED_BY]: String(process.pid) }),
        ...forwarded,
      },
    })
    if (started.state === 'exited') {
      checked.slot?.release()
    } else {
      checked.slot?.handOver(started.pid)
    }
    return started
  } catch (error) {
    checked.slot?.release()
    throw error
  }
}
