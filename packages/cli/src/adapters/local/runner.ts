import { existsSync } from 'node:fs'
import { DEFAULT_MAX_WORKSPACES, type SupervisorKind } from '@bernard/contracts/config'
import { readEnv } from '@bernard/contracts/env'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { type RecordOwner, recordDir } from '@bernard/orchestrator/record/layout'
import { ConfigError } from '#cli/config.ts'
import { LAUNCHED_BY_ENV } from '#cli/processes/lock.ts'
import { exec } from '#cli/processes/process.ts'
import { type Checkout, createGitRunner, type Purpose, TIMEOUT_PROBE } from '#cli/runners/git/git.ts'
import type { Runner, RunnerContext, RunnerSetup } from '#cli/runners/runner.ts'
import { stopLeftAttempts } from '#cli/runners/supervised-attempt.ts'
import type { Supervisor, Supervisors } from '#cli/runners/supervisor.ts'
import { takeWorkspaceSlot } from '#cli/runners/working-copy/workspace-slots.ts'
import { createBranches } from './branches.ts'
import { sessionEnv } from './session-env.ts'
import { supervisorHere } from './supervisor-here.ts'
import { localWorkspaceSlots } from './workspace-slots.ts'
import { copyIgnored, worktreeName, worktreeOf } from './worktrees.ts'

export interface LocalSettings {
  worktree: {
    /** Globs of the files git ignores, from the checkout's root, copied into each new worktree. */
    copy: string[]
    setup?: string | undefined
  }
  supervisor: SupervisorKind
  maxWorkspaces?: number | undefined
}

/**
 * The runner port on the developer's machine: the feature's steps run in a git worktree on the feature's branch,
 * and each ticket in flight in one on its own branch, all under the scratch folder. The developer's checkout is
 * left as it is. Each step is a fresh harness session. Nothing isolates the steps from the machine (IDR runner).
 */
export function createLocalRunner(
  settings: LocalSettings,
  {
    context,
    setup,
    supervisors,
  }: { context: RunnerContext; setup: Pick<RunnerSetup, 'choose' | 'say'>; supervisors: Supervisors },
): Runner {
  const { root, scratch, env, features, onEvent: emit } = context
  const folderOf = (owner: RecordOwner) => worktreeOf({ root, scratch }, owner)
  let supervisor: Supervisor = supervisors.none
  const { inRoot, hasBranch, oneFetchAtATime, branchesOf } = createBranches(root, context.naming)
  // The worktrees set up by this run for a step: setup runs again in a reused one, whose services may be gone.
  const ready = new Set<string>()
  const created = new Set<string>()
  const stopped = new AbortController()
  const { launchedBy } = readEnv(LAUNCHED_BY_ENV, env)
  const slots = localWorkspaceSlots(
    { root, scratch },
    {
      limit: settings.maxWorkspaces ?? DEFAULT_MAX_WORKSPACES,
      pollMs: context.pollMs,
      launchedBy: /^\d+$/.test(launchedBy ?? '') ? Number(launchedBy) : undefined,
    },
  )

  const stopLeftAttemptsIn = (folder: string) =>
    exec('bash', {
      args: ['-c', stopLeftAttempts(Object.values(supervisors), scratch)],
      cwd: folder,
      env: sessionEnv(env, { root }),
    })

  const createWorktree = async (checkout: Checkout, { name, folder }: { name: string; folder: string }) => {
    const { branch, from } = await branchesOf(checkout)
    // A branch without a worktree is a resumed run's, or a released ticket's: its worktree comes back on it.
    // One at a time with the fetches: a fetch reads the HEAD of every worktree, one of which may be half made.
    await oneFetchAtATime(() =>
      from === undefined
        ? inRoot('worktree', 'add', '-q', folder, branch)
        : inRoot('worktree', 'add', '-q', '--no-track', '-b', branch, folder, from),
    )
    emit({ type: 'environment', where: name, action: 'create' })
    created.add(name)
    await copyIgnored({ root, scratch }, { folder, globs: settings.worktree.copy })
  }

  const setupWorktree = async ({ name, folder }: { name: string; folder: string }) => {
    const { setup: command } = settings.worktree
    const action = created.has(name) ? 'create' : 'start'
    if (action === 'start') {
      emit({ type: 'environment', where: name, action })
    }
    if (command !== undefined) {
      // Warning: setup runs only as a step starts, once the attempts left in the worktree are stopped: never under one that still works there.
      await stopLeftAttemptsIn(folder)
      // A session may have written the scripts that setup runs, such as a package's install hook.
      const result = await exec('bash', {
        args: ['-s'],
        stdin: command,
        cwd: folder,
        env: sessionEnv(env, { root }),
      })
      if (result.code !== 0) {
        // The worktree stays, with the step's work: the next attempt sets it up again.
        const error = `setup failed (exit ${result.code}): ${result.stderr.trim().split('\n').slice(-3).join(' ')}`
        emit({ type: 'environment', where: name, action, error })
        throw new Error(error)
      }
    }
    ready.add(name)
    created.delete(name)
  }

  const slotForStep = async (owner: Checkout, { name, purpose }: { name: string; purpose: Purpose }) => {
    if (purpose === 'step') {
      await takeWorkspaceSlot(slots, { owner, name, emit, signal: stopped.signal })
    }
  }

  const removeWorktree = async (owner: RecordOwner) => {
    slots.release(worktreeName(owner))
    const folder = folderOf(owner)
    ready.delete(worktreeName(owner))
    created.delete(worktreeName(owner))
    if (!existsSync(folder)) {
      return
    }
    emit({ type: 'environment', where: worktreeName(owner), action: 'stop' })
    await stopLeftAttemptsIn(folder)
    // A ticket's record is untracked here, and the record store keeps it: it is no work to keep (IDR records-and-resume).
    if (owner.ticket !== undefined) {
      await exec('git', { args: ['clean', '-fdq', '--', recordDir(features, owner)], cwd: folder })
    }
    // Without --force: a worktree that holds uncommitted work stays, for the developer to look at.
    const removed = await exec('git', { args: ['worktree', 'remove', folder], cwd: root })
    if (removed.code !== 0) {
      const error = `the worktree stays: ${removed.stderr.trim()}`
      emit({ type: 'environment', where: worktreeName(owner), action: 'stop', error })
      throw new Error(error)
    }
  }

  const runner = createGitRunner(
    {
      name: worktreeName,
      async prepare(checkout, { name, purpose }) {
        const folder = folderOf(checkout)
        const exists = existsSync(folder)
        // Warning: a rejoined step's session may still work in the worktree, which its setup must not touch.
        if (purpose === 'rejoin') {
          if (!exists) {
            throw new StepNotFoundError(`${name} has no worktree to rejoin a step in`)
          }
          await slots.keep({ kind: checkout.ticket === undefined ? 'feature' : 'ticket', name })
          return
        }
        await slotForStep(checkout, { name, purpose })
        if (!exists) {
          await createWorktree(checkout, { name, folder })
        }
        if (purpose !== 'step' || ready.has(name)) {
          return
        }
        await setupWorktree({ name, folder })
      },
      shell: (owner, { script, ...options }) =>
        exec('bash', { args: ['-s'], ...options, stdin: script, cwd: folderOf(owner), env: sessionEnv(env, { root }) }),
      supervisor: async () => supervisor,
      supervisors,
      ticketBranches: 'local',
      runner: 'local',
      async discard(feature, ticket) {
        const owner = { feature, ticket }
        const folder = folderOf(owner)
        slots.release(worktreeName(owner))
        ready.delete(worktreeName(owner))
        created.delete(worktreeName(owner))
        if (existsSync(folder)) {
          emit({ type: 'environment', where: worktreeName(owner), action: 'stop' })
          await stopLeftAttemptsIn(folder)
          await inRoot('worktree', 'remove', '--force', folder)
        }
        const branch = context.naming.ticketBranch(feature, ticket)
        if (await hasBranch(branch)) {
          await inRoot('branch', '-q', '-D', branch)
        }
      },
      async release({ feature, ticket }, { landed = false } = {}) {
        // A resumed run releases again the tickets that were done before: their worktree is gone.
        await removeWorktree({ feature, ticket })
        // The branch goes once the worktree is gone, which holds it checked out: its work is on the feature's.
        const branch = context.naming.ticketBranch(feature, ticket)
        if (landed && (await hasBranch(branch))) {
          await inRoot('branch', '-q', '-D', branch)
        }
      },
      // A worktree holds nothing but its files, and its slot: the ticket's process lives on while it waits.
      park: async (feature, ticket) => slots.release(worktreeName({ feature, ticket })),
      releaseFeature: (feature) => removeWorktree({ feature }),
      parkFeature: async () => {},
    },
    context,
  )
  return {
    ...runner,
    stopAttached() {
      stopped.abort()
      return runner.stopAttached()
    },
    async prepare({ checked }) {
      if (!checked) {
        await refuseUnlessReady({ root, scratch }, env)
      }
      supervisor = await supervisorHere(supervisors[settings.supervisor], {
        root,
        env,
        setup,
        supervisors,
        warn: (message) => emit({ type: 'warning', message }),
      })
      // Forgets the worktrees whose folder is gone, before the tickets in parallel add theirs.
      await inRoot('worktree', 'prune')
    },
  }
}

export async function checkLocalRunner(
  settings: Pick<LocalSettings, 'supervisor'>,
  {
    checkout: { root, scratch },
    setup,
    supervisors,
  }: {
    checkout: { root: string; scratch: string }
    setup: Pick<RunnerSetup, 'choose' | 'say' | 'env'>
    supervisors: Supervisors
  },
): Promise<void> {
  await refuseUnlessReady({ root, scratch }, setup.env)
  if (setup.choose !== undefined) {
    await supervisorHere(supervisors[settings.supervisor], {
      root,
      env: setup.env,
      setup,
      supervisors,
      warn: setup.say,
    })
  }
}

/**
 * The worktrees live in the scratch folder, which must be git-ignored, or each step's checkpoint of a worktree would
 * take in the others.
 */
async function refuseUnlessReady(
  { root, scratch }: { root: string; scratch: string },
  env: Record<string, string | undefined>,
): Promise<void> {
  if ((await exec('git', { args: ['check-ignore', '-q', scratch], cwd: root })).code !== 0) {
    throw new ConfigError(
      `the local runner keeps its worktrees in ${scratch}, which git must ignore: add it to .gitignore`,
    )
  }
  // A command step runs under `timeout`, which macOS before 26 lacks (brew install coreutils puts it on the PATH).
  // Warning: the probe runs the flags the steps use, as macOS's own `timeout` rejects `--version` but runs them.
  if (
    (await exec('bash', { args: ['-c', TIMEOUT_PROBE], env: sessionEnv(env, { root }) }).catch(() => ({ code: 127 })))
      .code !== 0
  ) {
    throw new ConfigError(
      'the local runner runs command steps under a `timeout` that takes `-s` and `-k`: on macOS before 26, brew install coreutils',
    )
  }
}
