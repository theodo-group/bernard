import { spawn as spawnProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { readEnv } from '@bernard/contracts/env'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { CODER_ENV } from './env.ts'

/** Seconds the delete waits after the orchestrator is gone: the run session writes its exit file by then. */
const EXIT_GRACE_SECONDS = 3

const WAIT_THEN_DELETE = `while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; sleep ${EXIT_GRACE_SECONDS}; exec coder delete "$2" --yes`

interface Waiter {
  command: string
  args: string[]
  log: string
  env: Record<string, string | undefined>
}

export type SpawnWaiter = (waiter: Waiter) => void

/** The detached process that deletes the workspace once the process `pid` has exited. */
function waiterOf(
  { workspace, pid }: { workspace: string; pid: number },
  { log, env }: { log: string; env: Record<string, string | undefined> },
): Waiter {
  return { command: 'sh', args: ['-c', WAIT_THEN_DELETE, 'release', String(pid), workspace], log, env }
}

// Warning: the waiter outlives the orchestrator and the run session's pane: it has its own session, no terminal, and
// writes to a log file, which is the only place a failed delete shows.
export const spawnDetached: SpawnWaiter = ({ command, args, log, env }) => {
  mkdirSync(dirname(log), { recursive: true })
  const fd = openSync(log, 'a')
  try {
    spawnProcess(command, args, { detached: true, stdio: ['ignore', fd, fd], env }).unref()
  } finally {
    closeSync(fd)
  }
}

export interface HostRelease {
  pid: number
  spawn: SpawnWaiter
}

/** Whether the run is driven from inside the workspace: Coder names it in the environment of its sessions. */
export const runsIn = (workspace: string, env: Record<string, string | undefined>): boolean =>
  readEnv(CODER_ENV, env).workspaceName === workspace

/** Releases the workspace the run is driven from: its trace is in it until the run has exited and been archived. */
export function keepHost(
  { workspace, archived }: { workspace: string; archived: boolean },
  {
    emit,
    say,
    host,
    log,
    env,
  }: {
    emit: (event: RunnerEvent) => void
    say: (line: string) => void
    host: HostRelease
    log: string
    env: Record<string, string | undefined>
  },
): void {
  if (!archived) {
    emit({
      type: 'warning',
      message: `workspace ${workspace} is kept: it holds this run's trace. Delete it with \`coder delete ${workspace} --yes\``,
    })
    return
  }
  host.spawn(waiterOf({ workspace, pid: host.pid }, { log, env }))
  say(`workspace ${workspace} is deleted once this run has exited`)
}
