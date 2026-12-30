import {
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { EnvSpec } from '@bernard/contracts/env'
import { FeatureName } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { type Host, killTree, localHost, StartTimeUnreadable, startOf } from './processes.ts'

export const HolderSchema = z.object({ pid: z.number(), since: z.string() })
export type Holder = z.output<typeof HolderSchema>

/** A shell expression: the pid the lock file named by the variable `file` holds, empty when it has none. */
export const holderPidShell = (file: string) => `$(sed -n 's/.*"pid":\\([0-9][0-9]*\\).*/\\1/p' "${file}" 2>/dev/null)`

export class LockHeldError extends Error {}

export class FeatureHeldError extends LockHeldError {}

type HeldError = new (message: string) => LockHeldError

export class HolderUnknownError extends Error {}

function locksOf(root: string, scratch: string): string {
  return join(root, scratch, 'locks')
}

export function lockOf({ root, scratch }: { root: string; scratch: string }, feature: FeatureName): string {
  return join(locksOf(root, scratch), `${feature}.lock`)
}

export function holderOf(lock: string, host: Host = localHost): Holder | undefined {
  const holder = readHolder(lock)
  return holder !== undefined && holds(holder, host) ? holder : undefined
}

export const LAUNCHED_BY = 'BERNARD_LAUNCHED_BY'

export const LAUNCHED_BY_ENV = { launchedBy: { name: LAUNCHED_BY, secret: false } } as const satisfies EnvSpec

/** A lock this process holds, or that the process which launched it holds and has not handed over yet, is its own. */
export function adoptLock(lock: string, launchedBy?: number): (() => void) | undefined {
  const pid = holderOf(lock)?.pid
  if (pid === process.pid) {
    return holding(lock)
  }
  if (pid === undefined || pid !== launchedBy) {
    return undefined
  }
  rewrite(lock, { from: pid, to: process.pid })
  return readHolder(lock)?.pid === process.pid ? holding(lock) : undefined
}

// Warning: the run session a launch starts holds the slot the launch took for it, with no moment when the slot is free.
export function handLock(lock: string, pid: number): void {
  rewrite(lock, { from: process.pid, to: pid })
}

function rewrite(lock: string, { from, to }: { from: number; to: number }): void {
  if (readHolder(lock)?.pid !== from) {
    return
  }
  const own = `${lock}.${process.pid}.tmp`
  writeFileSync(own, JSON.stringify({ pid: to, since: new Date().toISOString() } satisfies Holder))
  renameSync(own, lock)
}

export function lockedBy(lock: string): number | undefined {
  return readHolder(lock)?.pid
}

export function stopHolder(lock: string, host: Host = localHost): Holder | undefined {
  const holder = holderOf(lock, host)
  if (holder === undefined) {
    return undefined
  }
  const killed = killTree(holder.pid, host)
  if (killed !== 'unsupported') {
    return killed === 'killed' ? holder : undefined
  }
  try {
    process.kill(holder.pid, 'SIGTERM')
    return holder
  } catch (error) {
    if (codeOf(error) === 'ESRCH' || codeOf(error) === 'EPERM') {
      return undefined
    }
    throw error
  }
}

export function heldFeatures(root: string, scratch: string): { feature: FeatureName; driver: Holder }[] {
  const locks = locksOf(root, scratch)
  const files = existsSync(locks) ? readdirSync(locks).filter((name) => name.endsWith('.lock')) : []
  return files.flatMap((name) => {
    const feature = FeatureName.parse(name.slice(0, -'.lock'.length))
    const driver = holderOf(lockOf({ root, scratch }, feature), { ...localHost, cached: true })
    return driver === undefined ? [] : [{ feature, driver }]
  })
}

export function takeLock(
  lock: string,
  {
    refused,
    host = localHost,
    heldError = LockHeldError,
  }: { refused: (holder: Holder) => string; host?: Host; heldError?: HeldError },
): () => void {
  mkdirSync(dirname(lock), { recursive: true })
  const own = `${lock}.${process.pid}.tmp`
  writeFileSync(own, JSON.stringify({ pid: process.pid, since: new Date().toISOString() } satisfies Holder))
  try {
    // Warning: a few rounds only, each one finds the lock gone, stale or held: a live holder ends the loop.
    for (let round = 0; round < 5; round += 1) {
      const release = tryTake({ own, lock }, { refused, host, heldError })
      if (release !== undefined) {
        return release
      }
    }
    throw new heldError(`the lock ${lock} keeps changing hands: run the command again`)
  } finally {
    unlinkSync(own)
  }
}

export async function whileTaken<T>(
  lock: string,
  { refused, work }: { refused: (holder: Holder) => string; work: () => Promise<T> },
): Promise<T> {
  const release = takeLock(lock, { refused, heldError: FeatureHeldError })
  try {
    return await work()
  } finally {
    release()
  }
}

export function heldBy(feature: FeatureName, advice = '') {
  return ({ pid, since }: Holder) =>
    `feature ${feature} is driven by process ${pid} since ${since}: \`bernard attach ${feature}\` follows it, answer it from \`bernard status\` once it stalls${advice}`
}

function linked({ own, lock }: { own: string; lock: string }): boolean {
  try {
    linkSync(own, lock)
    return true
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') {
      throw error
    }
    return false
  }
}

function tryTake(
  { own, lock }: { own: string; lock: string },
  { refused, host, heldError }: { refused: (holder: Holder) => string; host: Host; heldError: HeldError },
): (() => void) | undefined {
  if (linked({ own, lock })) {
    return holding(lock)
  }
  const held = holderOf(lock, host)
  if (held !== undefined) {
    throw new heldError(refused(held))
  }
  // A stale lock is moved aside before it is read again: of two processes that find it, one moves it.
  const aside = `${lock}.${process.pid}.stale`
  try {
    renameSync(lock, aside)
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return undefined
    }
    throw error
  }
  const moved = readHolder(aside)
  if (moved !== undefined && holds(moved, host)) {
    // A live process took the lock between the check and the move: it gets its lock back.
    try {
      linkSync(aside, lock)
    } finally {
      unlinkSync(aside)
    }
    throw new heldError(refused(moved))
  }
  unlinkSync(aside)
  return undefined
}

function holding(lock: string): () => void {
  const release = () => {
    process.off('exit', release)
    if (readHolder(lock)?.pid === process.pid) {
      unlinkSync(lock)
    }
  }
  process.on('exit', release)
  return release
}

function readHolder(lock: string): Holder | undefined {
  try {
    return parseJson(HolderSchema, { text: readFileSync(lock, 'utf8'), file: lock })
  } catch {
    return undefined
  }
}

// Warning: a lock outlives a holder killed without cleanup, and the OS may reuse its pid: a process that started after the lock was taken is not the holder.
export function holds({ pid, since }: Holder, host: Host): boolean {
  let started: number | undefined
  try {
    started = startOf(pid, host)
  } catch (error) {
    if (error instanceof StartTimeUnreadable) {
      throw new HolderUnknownError(`cannot tell whether process ${pid} still drives its feature: ${error.message}`)
    }
    throw error
  }
  return started !== undefined && started <= Date.parse(since) + 2000
}

function codeOf(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error ? String(error.code) : undefined
}
