import { STARTED_BY } from '#cli/author.ts'
import { MAX_WORKSPACES } from '#cli/config.ts'
import { LAUNCHED_BY } from '#cli/processes/lock.ts'
import type { RunSessionStart } from '#cli/runners/run-host.ts'
import type { CreateWorkspaceSlots } from '#cli/runners/working-copy/feature-slot.ts'
import { type LaunchSlot, queueLaunch } from '#cli/runners/working-copy/launch-queue.ts'
import type { QueuePlace } from '#cli/runners/working-copy/workspace-slots.ts'
import type { LaunchOf, Preflight } from '#cli/session/preflight.ts'
import { startRunSession } from './session.ts'

export class LaunchDroppedError extends Error {
  constructor() {
    super('launch dropped: not started')
  }
}

export async function queuedLaunch(
  { runner, root, scratch, feature, stillFree }: LaunchOf,
  {
    createWorkspaceSlots,
    env,
    signal,
    onQueued,
  }: {
    createWorkspaceSlots: CreateWorkspaceSlots
    env: Record<string, string | undefined>
    signal: AbortSignal
    onQueued: (place: QueuePlace) => void
  },
): Promise<LaunchSlot> {
  try {
    return await queueLaunch(createWorkspaceSlots(runner, { root, scratch, env }).ofFeature(feature), {
      root,
      scratch,
      check: stillFree,
      signal,
      onQueued,
    })
  } catch (error) {
    if (signal.aborted) {
      throw new LaunchDroppedError()
    }
    throw error
  }
}

export async function queuedAtTerminal(
  launch: LaunchOf,
  options: Omit<Parameters<typeof queuedLaunch>[1], 'signal'>,
): Promise<LaunchSlot> {
  const dropped = new AbortController()
  const drop = () => dropped.abort()
  process.once('SIGINT', drop)
  process.once('SIGHUP', drop)
  try {
    return await queuedLaunch(launch, { ...options, signal: dropped.signal })
  } finally {
    process.off('SIGINT', drop)
    process.off('SIGHUP', drop)
  }
}

export async function startedIn(
  checked: Preflight,
  {
    startedBy,
    args,
    forwarded,
  }: { startedBy: () => Promise<string>; args: string[]; forwarded: Record<string, string> },
): Promise<RunSessionStart> {
  try {
    const started = await startRunSession(checked.session, {
      args: [...args, ...(checked.restartAttached ? ['--restart-attached'] : [])],
      forwarded: {
        ...checked.credentials,
        [STARTED_BY]: await startedBy(),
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
