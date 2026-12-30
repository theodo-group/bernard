import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { UsageRunner } from '@bernard/contracts/record/usage'
import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import type { Exec } from '#cli/processes/process.ts'
import { publishDocuments } from '#cli/runners/feature-documents.ts'
import { type LiveAttempts, liveAttempts } from '#cli/runners/live-attempts.ts'
import { packFiles } from '#cli/runners/pack-files.ts'
import { placeFile } from '#cli/runners/place-file.ts'
import type { Runner, RunnerContext, TicketOwner } from '#cli/runners/runner.ts'
import type { ShellOptions } from '#cli/runners/shell.ts'
import type { Supervisor, Supervisors } from '#cli/runners/supervisor.ts'
import { readTicketFileOf } from '#cli/runners/ticket-files.ts'
import { currentSlug, discardTicket, releaseTicket, restartFeature } from '#cli/runners/working-copy/branches.ts'
import { gitWorkingCopy } from '#cli/runners/working-copy/working-copy.ts'
import type { WorkspaceSlots } from '#cli/runners/working-copy/workspace-slots.ts'
import { gitSteps } from './steps.ts'
import { type GitTurns, gitTurns, NoBranchError } from './turns.ts'

export { NoBranchError }

/**
 * What picks a working copy and its branches: a step's request, or a record's owner. A request names the
 * branches. An owner does not: a ticket's working copy is on the ticket's branch, and a feature's on its own.
 */
export type Checkout = RecordOwner & Partial<Pick<StepRequest, 'branch' | 'baseBranch'>>

export type Purpose = 'step' | 'rejoin' | 'script'

export const GIT_SCRIPT_TIMEOUT = 5 * 60_000

// WARNING: 124 is a `timeout` that ended the check itself, on a machine too slow to run it in a second: it takes the flags.
export const TIMEOUT_PROBE = '{ timeout -s TERM -k 60s 1s true || [ $? -eq 124 ]; }'

/**
 * Where a runner adapter keeps its working copies, and runs its scripts: Coder workspaces, local worktrees. Each
 * ticket in flight has its own working copy, on its branch, and the feature one on the feature's branch.
 */
export interface Place {
  /** The name of the owner's working copy, as the run's events show it. */
  name: (owner: RecordOwner) => string
  /**
   * Makes the owner's working copy ready: creates it, or starts it. Called before each git script, never twice at
   * once for a name. A feature's working copy created without a named branch is on the branch a step named, if one
   * did, or on the feature's unnamed branch from the checkout's base branch (IDR branches-and-pull-requests). A working copy that has no branch, and a
   * checkout with no base branch to make it from, is a `NoBranchError`. Only a `step` about to start sets it up; a
   * `script` reaches it with nothing run in it. To `rejoin` a step, an existing working copy is reached as it is, and a
   * missing one is a `StepNotFoundError`.
   */
  prepare: (checkout: Checkout, options: { name: string; purpose: Purpose }) => Promise<void>
  /** Runs a bash script at the root of the owner's working copy, once it is ready. */
  shell: (owner: RecordOwner, run: ShellOptions & { script: string }) => Promise<Exec>
  supervisor: (name: string) => Promise<Supervisor>
  supervisors: Supervisors
  runner: UsageRunner
  slots: WorkspaceSlots
  /** Where a ticket's branch is looked for, through the feature's working copy: locally, or on the remote. */
  ticketBranches: 'local' | 'remote'
  /**
   * Frees the working copy of a ticket that is `DONE`. Its branch stays, unless the ticket `landed` on the
   * feature's branch: its local branch goes too, once the working copy is gone.
   */
  release: (owner: TicketOwner, options?: { landed?: boolean }) => Promise<void>
  /** Frees what the working copy of a ticket that waits on a human holds, and keeps it: `prepare` makes it ready again. */
  park: (feature: FeatureName, ticket: TicketId) => Promise<void>
  /** Frees the working copy of a delivered feature. Its branch stays. */
  releaseFeature: (feature: FeatureName, release: { archived: boolean; pushed: boolean }) => Promise<void>
  /** Frees what the working copies of a feature over undone hold, and keeps them: `prepare` makes them ready again. */
  parkFeature: (feature: FeatureName, park: { archived: boolean }) => Promise<void>
  /** Drops a ticket's working copy and its local branch, for a run that starts the feature again. */
  discard: (feature: FeatureName, ticket: TicketId) => Promise<void>
}

export interface GitWork {
  place: Place
  context: RunnerContext
  turns: GitTurns
  timeoutProbe: string
  live: LiveAttempts
}

/** A feature with no branch has no slug and no files to pack: the read says so instead of making a working copy. */
const orNone = <T>(read: Promise<T>, none: T): Promise<T> =>
  read.catch((error: unknown) => (error instanceof NoBranchError ? none : Promise.reject(error)))

/**
 * The runner port over git working copies: each step is a fresh harness session in its owner's working copy, and
 * the checkpoints, restores, handoffs and records are git scripts run there, whatever the place.
 */
export function createGitRunner(place: Place, context: RunnerContext): Omit<Runner, 'prepare'> {
  const turns = gitTurns(place, { timeout: GIT_SCRIPT_TIMEOUT, emit: context.onEvent })
  const work: GitWork = { place, context, turns, timeoutProbe: TIMEOUT_PROBE, live: liveAttempts() }
  const { inTurn } = turns

  const featureSlug = (feature: FeatureName) => orNone(currentSlug(work, feature), undefined)

  return {
    ...gitSteps(work),

    async readyWorkingCopy(owner) {
      await turns.placeFor(owner, 'script')
    },

    packFiles: (owner, dir) => orNone(packFiles(work, { owner, dir }), ''),

    placeFile: (checkout, { path, content }) => placeFile(work, { checkout, path, content }),

    publishDocuments: (feature, line) => publishDocuments(work, { feature, line }),

    workingCopy: gitWorkingCopy(work),

    readTicketFile: (feature, ticket) => orNone(readTicketFileOf(work, { feature, ticket }), undefined),

    // The feature's working copy, created again, is on the branch a step named.
    featureSlug,

    discard: (owner, baseBranch) => discardTicket(work, { owner, baseBranch }),

    restartFeature: (feature, baseBranch) => restartFeature(work, { feature, baseBranch }),

    async park(feature, ticket) {
      await inTurn({ owner: { feature, ticket }, kind: 'release' }, () => {
        place.slots.free({ feature, ticket })
        return place.park(feature, ticket)
      })
    },

    async releaseFeature(feature, release) {
      await inTurn({ owner: { feature }, kind: 'release' }, () => {
        place.slots.free({ feature })
        return place.releaseFeature(feature, release)
      })
    },

    async parkFeature(feature, park) {
      await inTurn({ owner: { feature }, kind: 'release' }, () => place.parkFeature(feature, park))
    },

    release: (owner, { landed = false } = {}) => releaseTicket(work, { owner, landed }),
  }
}
