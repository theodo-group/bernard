import { createHash } from 'node:crypto'
import { linkSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const SYNC_LOCK_WAIT_MS = 30_000

const POLL_MS = 100

export class SyncBusyError extends Error {
  override name = 'SyncBusyError'
}

export async function withSyncLock<T>(
  path: string,
  { run, waitMs = SYNC_LOCK_WAIT_MS }: { run: () => Promise<T>; waitMs?: number },
): Promise<T> {
  const deadline = Date.now() + waitMs
  while (!acquire(path)) {
    const holder = holderOf(path)
    if (holder !== undefined && !alive(holder)) {
      release(path, holder)
      continue
    }
    if (Date.now() >= deadline) {
      throw new SyncBusyError(
        `another bernard sync of the project has run for over ${waitMs / 1000} s: process ${holder ?? 'unknown'}, which holds ${path}`,
      )
    }
    await setTimeout(POLL_MS)
  }
  try {
    return await run()
  } finally {
    release(path, process.pid)
  }
}

// Outside the project, so that no checkout, worktree or `git status` ever sees it.
export function syncLockPath(root: string): string {
  const id = createHash('sha256').update(canonical(root)).digest('hex').slice(0, 16)
  return join(tmpdir(), `bernard-sync-${id}.lock`)
}

function canonical(root: string): string {
  try {
    return realpathSync(root)
  } catch {
    return root
  }
}

// Warning: the lock appears with its pid already written, by a hard link, so no reader ever finds it empty.
function acquire(path: string): boolean {
  const own = `${path}.${process.pid}`
  writeFileSync(own, String(process.pid))
  try {
    linkSync(own, path)
    return true
  } catch (error) {
    if (isErrno(error, 'EEXIST')) {
      return false
    }
    throw error
  } finally {
    rmSync(own, { force: true })
  }
}

function holderOf(path: string): number | undefined {
  try {
    const pid = Number(readFileSync(path, 'utf8'))
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch (error) {
    if (isErrno(error, 'ENOENT')) {
      return undefined
    }
    throw error
  }
}

// Warning: removes the lock only while it still names `pid`, so a waiter that saw a dead holder never removes the lock
// another waiter took since. A pid reused by an unrelated process counts as alive: the wait then ends in SyncBusyError.
function release(path: string, pid: number): void {
  if (holderOf(path) === pid) {
    rmSync(path, { force: true })
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return isErrno(error, 'EPERM')
  }
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}
