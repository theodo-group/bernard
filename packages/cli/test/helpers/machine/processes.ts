import { existsSync, readFileSync } from 'node:fs'
import { heard } from '@bernard/testing/waits'

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// WARNING: longer than HANG_MS of vitest.config.ts, so that a process nothing stops fails its test rather than ends by itself.
export const LONGER_THAN_A_TEST_MS = 3_600_000
export const OUTLIVES_THE_TEST = `sleep ${LONGER_THAN_A_TEST_MS / 1_000}`

// WARNING: 0, which an empty pid file gives, and a negative number would kill a whole process group, the one of the tests for 0.
const killing = (pid: number, target: number) => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return
  }
  try {
    process.kill(target, 'SIGKILL')
  } catch (error) {
    // WARNING: macOS answers EPERM, not ESRCH, for a group whose members are all exiting.
    if (!(error instanceof Error && 'code' in error && (error.code === 'ESRCH' || error.code === 'EPERM'))) {
      throw error
    }
  }
}

export const killLeft = (pid: number) => killing(pid, pid)

export const killLeftGroup = (leader: number) => killing(leader, -leader)

export function gone(pid: number): Promise<void> {
  return heard(() => !alive(pid), {
    what: () => `the process ${pid} to end`,
    // WARNING: a poll, as no event tells the end of a process that is not a child of this one.
    subscribe: (changed) => {
      const poll = setInterval(changed, 50)
      return () => clearInterval(poll)
    },
  })
}

export function killListed(file: string): void {
  const pids = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : []
  for (const pid of pids.filter(alive)) {
    process.kill(pid, 'SIGKILL')
  }
}
