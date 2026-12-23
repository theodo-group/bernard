import { matchesGlob } from 'node:path'
import { messageOf } from '#orchestrator/error-message.ts'
import type { StepRunner, StepRunOptions, WorkingCopy } from '#orchestrator/ports.ts'
import { CONTROL_OR_FORMAT, shownPath } from '#orchestrator/shown-text.ts'
import type { StepState } from '#orchestrator/step/state.ts'
import type { ScopeVerdict, StepRequest, StepRun } from '#orchestrator/step/step.ts'
import type { LiveSessions, Strays } from './live-sessions.ts'

export const OUT_OF_SCOPE_WRITE = 'out-of-scope-write'

const SCOPE_CHECK_TIMEOUT_MS = 60_000
const SCOPE_CHECK_TRIES = 3

export async function runSession(
  request: StepRequest,
  {
    run,
    workingCopy,
    sessions,
    rejoin,
    ...options
  }: StepRunOptions & { run: StepRunner['run']; workingCopy: WorkingCopy; sessions: LiveSessions; rejoin: boolean },
): Promise<StepRun> {
  const scope = request.writeScope
  if (scope === undefined) {
    return run(request, options)
  }
  const checkpoint = await workingCopy.checkpoint(request, {
    rejoin,
    ...(request.checkpoint !== undefined && { given: request.checkpoint }),
  })
  let ran: StepRun
  try {
    ran = await sessions.live(request, () => run(request, options))
  } catch (error) {
    const unsaved = await restoreOutside(request, { sessions, signal: options.signal, workingCopy, checkpoint }).catch(
      (restoreError: unknown) => {
        throw new Error(`${messageOf(error)}; restoring the working copy failed too: ${messageOf(restoreError)}`, {
          cause: error,
        })
      },
    )
    if (unsaved !== undefined) {
      throw new Error(
        `${messageOf(error)}; the files outside the write scope were restored, but saving their patch failed, so the changes are lost: ${messageOf(unsaved.error)}`,
        { cause: error },
      )
    }
    throw error
  }
  return { ...ran, outcome: { ...ran.outcome, scopeCheck: { checkpoint } } }
}

async function restoreOutside(
  request: StepRequest,
  {
    sessions,
    signal,
    workingCopy,
    checkpoint,
  }: { sessions: LiveSessions; signal?: AbortSignal | undefined; workingCopy: WorkingCopy; checkpoint: string },
): Promise<{ error: unknown } | undefined> {
  const { found: outside } = await outsideOnceQuiet(request, {
    sessions,
    signal,
    outsideNow: () => outsideOf(request, { workingCopy, checkpoint }),
  })
  if (outside.length === 0) {
    return undefined
  }
  const unsaved = await workingCopy.saveOutside(request, { checkpoint, paths: outside }).then(
    () => undefined,
    (error: unknown) => ({ error }),
  )
  await workingCopy.restore(request, { checkpoint, paths: outside })
  return unsaved
}

const outsideOf = async (
  request: StepRequest,
  { workingCopy, checkpoint, timeout }: { workingCopy: WorkingCopy; checkpoint: string; timeout?: number },
): Promise<string[]> => {
  const scope = [...(request.writeScope ?? []), ...(request.siblingScopes ?? [])]
  const changed = await workingCopy.changedSince(request, { checkpoint, timeout })
  return changed.filter((path) => !isRecord(path) && !scope.some((glob) => inScope(path, glob)))
}

async function outsideOnceQuiet(
  request: StepRequest,
  {
    sessions,
    signal,
    outsideNow,
  }: { sessions: LiveSessions; signal?: AbortSignal | undefined; outsideNow: () => Promise<string[]> },
): Promise<{ found: string[]; strays: Strays }> {
  const first = await outsideNow()
  const running = sessions.running(request)
  if (first.length === 0 && running) {
    return { found: first, strays: new Map() }
  }
  const strays = await sessions.quiet(request, signal)
  const found = running ? await outsideNow() : first
  addStrays(strays, { request, paths: found })
  return { found, strays }
}

function addStrays(strays: Strays, { request, paths }: { request: StepRequest; paths: string[] }) {
  for (const path of paths) {
    if (!strays.has(path)) {
      strays.set(path, request.ref.step)
    }
  }
}

async function withTries<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await run()
    } catch (error) {
      if (signal.aborted || tries === SCOPE_CHECK_TRIES) {
        throw error
      }
    }
  }
}

/**
 * Restores the files a session wrote outside its write scope, each git call tried 3 times under its own timeout.
 * Resolves to the outcome after the check, or to a restart when the checkpoint it needs is gone: asked unless the
 * check directly follows its own live session.
 */
export async function checkScope(
  request: StepRequest,
  {
    workingCopy,
    sessions,
    session: { outcome, checkpoint },
    verifyCheckpoint,
    signal,
  }: {
    workingCopy: WorkingCopy
    sessions: LiveSessions
    session: NonNullable<StepState['session']>
    verifyCheckpoint: boolean
    signal: AbortSignal
  },
): Promise<ScopeVerdict> {
  if (verifyCheckpoint && !(await withTries(signal, () => workingCopy.holdsCheckpoint(request, checkpoint)))) {
    return { restart: true }
  }
  const { found, strays } = await outsideOnceQuiet(request, {
    sessions,
    signal,
    outsideNow: () =>
      withTries(signal, () => outsideOf(request, { workingCopy, checkpoint, timeout: SCOPE_CHECK_TIMEOUT_MS })),
  })
  const outside = [...strays.keys()]
  if (outside.length === 0) {
    return outcome
  }
  const kept = [
    ...(found.length === 0 ? [] : [await keepPatch(request, { workingCopy, checkpoint, paths: found, signal })]),
    ...keptByOthers(strays, found),
  ].join('; ')
  if (found.length > 0) {
    await withTries(signal, () =>
      workingCopy.restore(request, { checkpoint, paths: found, timeout: SCOPE_CHECK_TIMEOUT_MS }),
    )
  }
  const scope = (request.writeScope ?? []).join(', ')
  const names = outside.map(shownPath).join(', ')
  if (outcome.result === 'blocked') {
    const restored = `the orchestrator restored, outside the write scope (${scope}): ${names}`
    return {
      ...outcome,
      restored: found,
      error: outcome.error === undefined ? restored : `${outcome.error} ${restored}`,
    }
  }
  const wrote =
    request.siblingScopes === undefined
      ? `wrote outside its write scope (${scope}), so the orchestrator restored: ${names}.`
      : `a lane of its parallel step wrote outside the write scope of every lane (its own: ${scope}), so the orchestrator restored: ${names}. It cannot tell which lane wrote them, so it fails every lane whose session ran since the last check.`
  return {
    ...outcome,
    result: 'failed',
    failureClass: OUT_OF_SCOPE_WRITE,
    restored: found,
    error: `${wrote} ${kept}: make the change within the scope, or return blocked naming the files outside it that the ticket needs.`,
  }
}

async function keepPatch(
  request: StepRequest,
  {
    workingCopy,
    checkpoint,
    paths,
    signal,
  }: { workingCopy: WorkingCopy; checkpoint: string; paths: string[]; signal: AbortSignal },
): Promise<string> {
  try {
    const notKept = await withTries(signal, () => workingCopy.saveOutside(request, { checkpoint, paths }))
    return `The changes are kept as a patch in the step's record folder${notKept.length > 0 ? `, except ${notKept.map(shownPath).join(', ')} (binary)` : ''}, and a human can allow them`
  } catch (error) {
    return `Saving the patch of the changes failed, so they are lost: ${messageOf(error)}`
  }
}

function keptByOthers(strays: Strays, found: string[]): string[] {
  const others = [...strays].filter(([path]) => !found.includes(path))
  return [...new Set(others.map(([, step]) => step))].map(
    (step) =>
      `${others
        .filter(([, by]) => by === step)
        .map(([path]) => shownPath(path))
        .join(', ')} are kept as a patch in the record folder of ${step}`,
  )
}

// Warning: `matchesGlob` never lets `*` or `**` match a segment that starts with a dot, so `demo/**` would miss
// `demo/app/.factory/`. Prefixing every segment but `**` on both sides keeps the match and lets dot folders in.
const undotted = (path: string) =>
  path
    .split('/')
    .map((segment) => (segment === '**' ? segment : `_${segment}`))
    .join('/')
/** @public Read by `bernard resume --allow`, to put back only the restored files an allowance covers. */
export const inScope = (path: string, glob: string) => matchesGlob(undotted(path), undotted(glob))

/**
 * The glob that matches `path` and nothing else: each character `matchesGlob` reads as a pattern goes in a bracket.
 * Except a backslash, which becomes `?` and so matches any one character but `/`: `matchesGlob` reads every
 * backslash of a glob as a `/`, so no glob holds a literal one. A control or
 * format character becomes `?` too: a human reads the glob in a terminal.
 * @public Read by `bernard status`, to suggest an allowance of the exact restored files.
 */
export const literalGlob = (path: string) =>
  path
    .replace(/[*?[{}()+@]|\\/g, (char) => (char === '\\' ? '?' : `[${char}]`))
    .replace(CONTROL_OR_FORMAT, (char) => '?'.repeat(char.length))

/** A ticket's record is written by every step and by the orchestrator: it is outside every write scope (IDR records-and-resume). */
const isRecord = (path: string) => path.split('/').includes('.pipeline')
