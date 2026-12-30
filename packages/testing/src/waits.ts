import { AsyncLocalStorage } from 'node:async_hooks'
import type { FeatureRun } from '@bernard/orchestrator/feature/feature-run'
import type { FeatureSnapshot } from '@bernard/orchestrator/status/status'
import { type AnyActorRef, type SnapshotFrom, waitFor } from 'xstate'

const signals = new AsyncLocalStorage<AbortSignal>()

export const withSignal = (signal: AbortSignal, run: () => Promise<void>) => signals.run(signal, run)

const described = (what: () => string) => {
  try {
    return what()
  } catch (error) {
    return `what could not be described: ${error}`
  }
}

export async function waiting<T>(what: () => string, wait: (stopped: AbortSignal) => Promise<T>): Promise<T> {
  // WARNING: outside vitest, such as in a demo script, nothing ends a wait: the script's caller must.
  const stopped = signals.getStore() ?? new AbortController().signal
  stopped.throwIfAborted()
  const explain = () => {
    if (stopped.reason instanceof Error) {
      // WARNING: vitest aborts the signal before it reports the error it aborts it with: changing its message is what shows in the report.
      stopped.reason.message += `\nIt was waiting for ${described(what)}`
    }
  }
  stopped.addEventListener('abort', explain, { once: true })
  try {
    return await wait(stopped)
  } finally {
    stopped.removeEventListener('abort', explain)
  }
}

export type Subscribe = (changed: () => void) => () => void

export function heard(
  check: () => boolean | Promise<boolean>,
  { what, subscribe }: { what: () => string; subscribe: Subscribe },
): Promise<void> {
  return waiting(what, async (stopped) => {
    let change = Promise.withResolvers<void>()
    const changed = () => change.resolve()
    const unsubscribe = subscribe(changed)
    stopped.addEventListener('abort', changed)
    try {
      for (;;) {
        stopped.throwIfAborted()
        // WARNING: renewed before the check, so that a change during the check is not lost.
        change = Promise.withResolvers<void>()
        if (await check()) {
          return
        }
        await change.promise
      }
    } finally {
      stopped.removeEventListener('abort', changed)
      unsubscribe()
    }
  })
}

// WARNING: holds for in-memory doubles only: every pending promise settles before the next macrotask, not a timer nor I/O.
export const idle = () => new Promise<void>((resolve) => setImmediate(resolve))

// WARNING: for in-memory doubles only, which announce no change: it checks at every macrotask, so a wait on I/O would keep a core busy.
export function untilInMemory(condition: () => boolean): Promise<void> {
  return waiting(
    () => String(condition),
    async (stopped) => {
      while (!condition()) {
        await idle()
        stopped.throwIfAborted()
      }
    },
  )
}

export function snapshotWhen<Actor extends AnyActorRef>(
  actor: Actor,
  done: (snapshot: SnapshotFrom<Actor>) => boolean,
): Promise<SnapshotFrom<Actor>> {
  return waiting(
    () => {
      const now = actor.getSnapshot()
      return `${done}, the actor being ${now.status} at ${JSON.stringify(now.value)}`
    },
    (signal) => waitFor(actor, done, { signal }),
  )
}

export function reached(
  run: Pick<FeatureRun, 'snapshot'>,
  matches: (snapshot: FeatureSnapshot) => boolean,
): Promise<FeatureSnapshot> {
  return waiting(
    () => `${matches}, the run being ${run.snapshot.status} at ${JSON.stringify(run.snapshot.value)}`,
    async (stopped) => {
      while (!matches(run.snapshot)) {
        await idle()
        stopped.throwIfAborted()
      }
      return run.snapshot
    },
  )
}
