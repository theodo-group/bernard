import { randomUUID } from 'node:crypto'
import type { ActorId } from '@bernard/contracts/actor-id'
import { type TicketId, WorkId } from '@bernard/contracts/ids'
import type { WorkKind } from '@bernard/contracts/record/trace'
import { messageOf } from '#cli/errors.ts'
import type { WorkEvent } from '#cli/runners/runner.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import { spoken } from '#cli/time.ts'
import { excludeFromGit, RECORDS_EXCLUDE } from './exclude.ts'
import type { Place, Purpose } from './git.ts'
import type { WorkingCopyRef } from './working-copy-ref.ts'

type GitShell = (script: string) => Promise<string>

/**
 * A piece of the orchestrator's work: the working copy it runs in, by its actor, what kind it is, and the ticket it is
 * for when that is not the actor's, such as a ticket's record committed in the feature's working copy.
 */
interface WorkPiece {
  actorId: ActorId
  kind: WorkKind
  ticket?: TicketId | undefined
}

interface GitScript {
  kind: WorkKind
  script: string
}

/**
 * A working copy is asked for with no branch to make it from: the actor has none yet, and the request names no
 * base branch. A read takes it for nothing to read, so
 * the work that met it ends ok.
 */
export class NoBranchError extends Error {}

class GitTimeoutError extends Error {}

interface Turn<T> {
  kind: WorkKind
  ticket?: TicketId | undefined
  work: (shell: GitShell) => Promise<T>
  timeout?: number | undefined
}

export interface GitTurns {
  /** Runs the work once the earlier work on the same working copy is done, so their git commands never mix. */
  inTurn: <T>(piece: WorkPiece, work: () => Promise<T>) => Promise<T>
  /** The actor's working copy, made ready if needed. */
  placeFor: (checkout: WorkingCopyRef, purpose: Purpose) => Promise<string>
  /** Runs the work in the actor's working copy, in its turn, with a function that runs one git script there. */
  gitTurn: <T>(checkout: WorkingCopyRef, turn: Turn<T>) => Promise<T>
  gitWithin: (checkout: WorkingCopyRef, run: GitScript & { timeout: number | undefined }) => Promise<string>
  git: (checkout: WorkingCopyRef, run: GitScript) => Promise<string>
  timeout: number
}

export function gitTurns(
  place: Place,
  { timeout: scriptTimeout, emit }: { timeout: number; emit: (event: WorkEvent) => void },
): GitTurns {
  const pending = new Map<string, Promise<unknown>>()
  let sequence = 0

  const inTurn = <T>({ actorId, kind, ticket = actorId.ticket }: WorkPiece, work: () => Promise<T>): Promise<T> => {
    const where = place.name(actorId)
    sequence += 1
    const workId = WorkId.parse(`${where}/${sequence}-${kind}`)
    const traced = { workId, where, kind, ...(ticket !== undefined && { ticket }) }
    emit({ type: 'work.queued', ...traced })
    const run = async () => {
      emit({ type: 'work.start', ...traced })
      try {
        const result = await work()
        emit({ type: 'work.end', ...traced })
        return result
      } catch (error) {
        if (error instanceof NoBranchError) {
          emit({ type: 'work.end', ...traced })
          throw error
        }
        emit({
          type: 'work.end',
          ...traced,
          error: messageOf(error),
          ...(error instanceof GitTimeoutError && { timedOut: true as const }),
        })
        throw error
      }
    }
    const done = (pending.get(where) ?? Promise.resolve()).then(run)
    pending.set(
      where,
      done.catch(() => undefined),
    )
    return done
  }

  const placeFor = async (checkout: WorkingCopyRef, purpose: Purpose): Promise<string> => {
    const name = place.name(checkout.actorId)
    await inTurn({ actorId: checkout.actorId, kind: 'prepare' }, () => place.prepare(checkout, { name, purpose }))
    return name
  }

  const gitTurn = async <T>(checkout: WorkingCopyRef, { kind, ticket, work, timeout = scriptTimeout }: Turn<T>) => {
    const where = place.name(checkout.actorId)
    return inTurn({ actorId: checkout.actorId, kind, ticket }, async () => {
      await place.prepare(checkout, { name: where, purpose: 'script' })
      return work(async (script) => {
        // Warning: `timeout` kills the whole script, git included, so no orphan keeps `.git/index.lock`; the shell's own timeout is only the backstop.
        // Warning: a script holds file names a session chose, and one may hold any line: a fixed end would let it run the rest as shell.
        const end = `BERNARD_GIT_SCRIPT_${randomUUID()}`
        const guarded = [
          'file=$(mktemp) || exit 1',
          'trap \'rm -f "$file"\' EXIT',
          `cat > "$file" <<'${end}' || exit 1`,
          'set -euo pipefail',
          ...excludeFromGit(RECORDS_EXCLUDE),
          script,
          end,
          `timeout -s TERM -k 5s ${timeout / 1000}s bash "$file" </dev/null`,
        ].join('\n')
        const { code, stdout, stderr, timedOut } = await place.shell(checkout.actorId, {
          script: guarded,
          timeout: timeout + 10_000,
        })
        if (timedOut || code === 124 || code === 137) {
          throw new GitTimeoutError(`git in ${where} timed out after ${spoken(timeout)}`)
        }
        if (code !== 0) {
          throw new Error(`git in ${where} failed: ${redactUserinfo(stderr.trim())}`)
        }
        return stdout
      })
    })
  }

  const gitWithin = (
    checkout: WorkingCopyRef,
    { kind, script, timeout }: GitScript & { timeout: number | undefined },
  ) => gitTurn(checkout, { kind, work: (shell) => shell(script), timeout })

  const git = (checkout: WorkingCopyRef, { kind, script }: GitScript) =>
    gitWithin(checkout, { kind, script, timeout: undefined })

  return { inTurn, placeFor, gitTurn, gitWithin, git, timeout: scriptTimeout }
}
