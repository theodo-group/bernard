import { messageOf } from '#cli/errors.ts'
import type { Check } from '#cli/forges/forge.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import { sleep } from '#cli/time.ts'
import type { Tools } from './delivery.ts'

/** The waits of the green-CI rule, in milliseconds. */
export interface Timing {
  /** The time every check has to register, counted from the pull request's update. */
  registerMs: number
  /** The cap on the whole command, under the 10 minutes a shell tool allows. */
  watchMs: number
  /** The time between two reads of the checks. */
  pollMs: number
}

export const TIMING: Timing = { registerMs: 90_000, watchMs: 540_000, pollMs: 10_000 }

/** What the wait reads: the checks, and whether what carries them conflicts with its base, when that matters. */
export interface Watched {
  checks: () => Promise<Check[]>
  noCheckHint?: string
  conflict?: {
    read: () => Promise<boolean | undefined>
    bringUpToDate: () => Promise<void>
    message: string
  }
}

export interface WaitContext extends Pick<Tools, 'blocked' | 'failed' | 'showStderr'> {
  started: number
  timing: Timing
  capSpentOn?: string | undefined
  out: (line: string) => void
}

interface Watch {
  watched: Watched
  context: WaitContext
  updated: number
  previous: string | undefined
  merged: boolean
  lastConflicts: boolean | undefined
}

type Next = 'again' | 'sleep' | 'green'

/**
 * The green-CI rule, fail-closed: green needs the registration window to be over, then two reads of the checks, a
 * poll apart, that give the same non-empty set, every one passed. The checks are polled within the command's cap. A
 * pull request that conflicts with its base is brought up to date once, then waited on again: the conflict is read
 * before the wait, on each poll that finds no check, and before returning green.
 */
export async function waitForChecks(watched: Watched, context: WaitContext): Promise<void> {
  const watch: Watch = {
    watched,
    context,
    updated: Date.now(),
    previous: undefined,
    merged: false,
    lastConflicts: undefined,
  }
  await bringUpIfConflicting(watch)
  for (;;) {
    const checks: Check[] = await watched.checks().catch((error) => unread(context, error))
    const next = checks.length === 0 ? await withoutChecks(watch) : await withChecks(watch, checks)
    if (next === 'green') {
      return
    }
    if (next === 'sleep') {
      await sleep(context.timing.pollMs)
    }
  }
}

function overCap({ started, timing }: WaitContext): boolean {
  return Date.now() - started >= timing.watchMs
}

function ranOut({ blocked, capSpentOn }: WaitContext, reason: string): never {
  return blocked(capSpentOn === undefined ? reason : `${reason}; the time ran out because ${capSpentOn}`)
}

function unread({ showStderr, blocked }: WaitContext, error: unknown): never {
  showStderr(messageOf(error))
  return blocked(
    "the forge could not read the checks or whether the pull request conflicts, with the message above: check the forge tool's sign-in and the network",
  )
}

async function bringUpIfConflicting(watch: Watch): Promise<boolean> {
  const { watched, context } = watch
  const { conflict } = watched
  if (conflict === undefined) {
    return false
  }
  watch.lastConflicts = await conflict.read().catch((error) => unread(context, error))
  if (watch.lastConflicts !== true) {
    return false
  }
  if (watch.merged) {
    return context.failed({ class: 'conflict', error: conflict.message })
  }
  await conflict.bringUpToDate()
  watch.merged = true
  watch.updated = Date.now()
  watch.previous = undefined
  return true
}

async function withoutChecks(watch: Watch): Promise<Next> {
  const { context } = watch
  if (await bringUpIfConflicting(watch)) {
    return 'again'
  }
  if (Date.now() - watch.updated >= context.timing.registerMs) {
    context.blocked(
      `no check is registered after a wait.${watch.lastConflicts === undefined ? ' The forge had not said whether it conflicts with its base.' : ''} The cause is outside the code: the pipeline that should have started did not${watch.watched.noCheckHint ?? ''}`,
    )
  }
  if (overCap(context)) {
    ranOut(context, 'no check is registered yet, and the wait ran out of time')
  }
  return 'sleep'
}

async function withChecks(watch: Watch, checks: Check[]): Promise<Next> {
  const { context } = watch
  refuseFailed(context, checks)
  refuseUnapproved(context, checks)
  const pending = checks.filter((check) => check.state === 'pending')
  return pending.length === 0 ? settle(watch, checks) : stillPending(watch, pending)
}

function refuseFailed({ out, failed }: WaitContext, checks: Check[]) {
  const red = checks.filter((check) => check.state === 'failed')
  for (const check of red) {
    out(`failed check: ${check.name} (${check.forgeState}) ${redactUserinfo(check.link)}`)
  }
  if (red.length > 0) {
    failed({
      class: 'ci-red',
      error: `${red.length} check(s) failed: ${red.map((check) => check.name).join(', ')}`,
      handoff: {
        failedChecks: red.map((check) => ({
          name: check.name,
          state: check.forgeState,
          link: redactUserinfo(check.link),
        })),
      },
    })
  }
}

function refuseUnapproved({ out, blocked }: WaitContext, checks: Check[]) {
  const waiting = checks.filter((check) => check.state === 'approval')
  for (const check of waiting) {
    out(`check waiting for an approval: ${check.name} ${redactUserinfo(check.link)}`)
  }
  if (waiting.length > 0) {
    blocked(`a check waits for a person to approve its run: ${waiting.map((check) => check.name).join(', ')}`)
  }
}

async function settle(watch: Watch, checks: Check[]): Promise<Next> {
  const { context } = watch
  // Green needs the same set twice, after the registration window: a check that registers late is not missed.
  const set = JSON.stringify(checks.map(({ name, state, link }) => [name, state, link]).sort())
  if (set === watch.previous && Date.now() - watch.updated >= context.timing.registerMs) {
    return (await bringUpIfConflicting(watch)) ? 'again' : 'green'
  }
  watch.previous = set
  if (overCap(context)) {
    ranOut(context, 'the checks keep changing and have not settled')
  }
  return 'sleep'
}

function stillPending(watch: Watch, pending: Check[]): Next {
  const { context } = watch
  watch.previous = undefined
  if (overCap(context)) {
    ranOut(context, `the checks have not concluded: ${pending.map((check) => check.name).join(', ')}`)
  }
  return 'sleep'
}
