import { spawn as spawnProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { readEnv } from '@bernard/contracts/env'
import { holderPidShell } from '#cli/processes/lock.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { CODER_ENV } from './env.ts'

/** Seconds the delete waits after the orchestrator is gone: the run session writes its exit file by then. */
const EXIT_GRACE_SECONDS = 3

const STOP_GRACE_MINUTES = 30

const WAIT_THEN_DELETE = `while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; sleep ${EXIT_GRACE_SECONDS}; exec coder delete "$2" --yes`

// Warning: a run started on the feature in the meantime holds its lock and drives from the workspace, and a step a
// detached supervisor still runs there is one a resumed run follows: the stop leaves the workspace running. A run that
// takes the feature between the check and the stop is stopped with it. A run that took the feature and ended undone
// during the wait left a waiter of its own, whose pid is in the `latest` file: the older one leaves the stop to it.
const waitThenStop = (detachedRunning: string) =>
  [
    'echo "$$" > "$6"',
    'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done',
    'sleep "$4"',
    'latest=$(cat "$6" 2>/dev/null)',
    'if [ -n "$latest" ] && [ "$latest" != "$$" ]; then echo "workspace $2 is left to the stop of a later run"; exit 0; fi',
    `holder=${holderPidShell('$3')}`,
    'if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then echo "workspace $2 is not stopped: process $holder drives its feature"; exit 0; fi',
    `if (\ncd "$5" || exit 1\n${detachedRunning}\n); then echo "workspace $2 is not stopped: a step still runs in it"; exit 0; fi`,
    'exec coder stop "$2" --yes',
  ].join('\n')

interface Waiter {
  command: string
  args: string[]
  log: string
  env: Record<string, string | undefined>
}

export type SpawnWaiter = (waiter: Waiter) => void

/** What the waiter does to the workspace: deletes it, or stops it unless a later waiter wrote its pid in `latest`, a live process holds the feature's `lock` or a detached step runs in `dir`. */
export type HostEnd =
  | { mode: 'delete'; pushed: boolean }
  | { mode: 'stop'; lock: string; latest: string; dir: string; detachedRunning: string }

/** The detached process that deletes or stops the workspace once the process `pid` has exited. */
function waiterOf(
  { workspace, pid, end, graceSeconds }: { workspace: string; pid: number; end: HostEnd; graceSeconds: number },
  { log, env }: { log: string; env: Record<string, string | undefined> },
): Waiter {
  const args =
    end.mode === 'delete'
      ? ['-c', WAIT_THEN_DELETE, 'release', String(pid), workspace]
      : [
          '-c',
          waitThenStop(end.detachedRunning),
          'park',
          String(pid),
          workspace,
          end.lock,
          String(graceSeconds),
          end.dir,
          end.latest,
        ]
  return { command: 'sh', args, log, env }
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
  stopGraceSeconds?: number | undefined
}

/** Whether the run is driven from inside the workspace: Coder names it in the environment of its sessions. */
export const runsIn = (workspace: string, env: Record<string, string | undefined>): boolean =>
  readEnv(CODER_ENV, env).workspaceName === workspace

/**
 * Deletes or stops the workspace the run is driven from, once the run has exited: its trace is in it until then. A
 * deleted one goes only once the trace is archived and every record pushed; a stopped one keeps its disk, both with it.
 */
export function keepHost(
  { workspace, archived, end }: { workspace: string; archived: boolean; end: HostEnd },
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
  if (end.mode === 'delete' && !end.pushed) {
    emit({
      type: 'warning',
      message: `workspace ${workspace} is kept: it holds records that are not pushed to the remote. Once they are, delete it with \`coder delete ${workspace} --yes\``,
    })
    return
  }
  if (end.mode === 'delete' && !archived) {
    emit({
      type: 'warning',
      message: `workspace ${workspace} is kept: it holds this run's trace. Delete it with \`coder delete ${workspace} --yes\``,
    })
    return
  }
  if (!archived) {
    emit({
      type: 'warning',
      message: `workspace ${workspace} is stopped, never deleted: it holds this run's trace`,
    })
  }
  host.spawn(
    waiterOf(
      { workspace, pid: host.pid, end, graceSeconds: host.stopGraceSeconds ?? STOP_GRACE_MINUTES * 60 },
      { log, env },
    ),
  )
  say(
    end.mode === 'delete'
      ? `workspace ${workspace} is deleted once this run has exited`
      : `workspace ${workspace} is stopped ${STOP_GRACE_MINUTES} min after this run has exited, unless a run drives its feature by then`,
  )
}
