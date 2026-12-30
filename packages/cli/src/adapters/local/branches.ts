import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { BranchName, type FeatureName, type TicketId } from '@bernard/contracts/ids'
import { ConfigError } from '#cli/config.ts'
import { type Exec, exec } from '#cli/processes/process.ts'
import { NoBranchError } from '#cli/runners/git/git.ts'
import type { WorkingCopyRef } from '#cli/runners/git/working-copy-ref.ts'

export interface Branches {
  inRoot: (...args: string[]) => Promise<Exec>
  hasBranch: (branch: BranchName) => Promise<boolean>
  oneFetchAtATime: <T>(work: () => Promise<T>) => Promise<T>
  branchesOf: (checkout: WorkingCopyRef) => Promise<{ branch: BranchName; from: string | undefined }>
}

export function createBranches(root: string, naming: BranchNaming): Branches {
  const inRoot = (...args: string[]) => git(root, args)
  const hasBranch = async (branch: BranchName) =>
    (await exec('git', { args: ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], cwd: root })).code === 0

  // The checkout's fetches, one at a time: the tickets in parallel would collide on the lock of the ref they update.
  let fetching: Promise<unknown> = Promise.resolve()
  const oneFetchAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const done = fetching.then(work)
    fetching = done.catch(() => undefined)
    return done
  }

  /** Whether the remote's branch was fetched: false without a remote, or when it has no such branch. */
  const fetchBranch = async (branch: BranchName): Promise<boolean> => {
    const fetched = await exec('git', {
      args: ['fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`],
      cwd: root,
    })
    if (fetched.code === 0) {
      return true
    }
    // A checkout without a remote, or a remote without the branch, starts from its own; any other failure is not
    // read as "no newer branch", which would cut the worktree from a stale one without a word.
    if ((await exec('git', { args: ['remote', 'get-url', 'origin'], cwd: root })).code !== 0) {
      return false
    }
    const remote = await exec('git', {
      args: ['ls-remote', '--exit-code', '-q', '--heads', 'origin', branch],
      cwd: root,
    })
    if (remote.code === 2) {
      return false
    }
    throw new Error(`the fetch of ${branch} failed: ${fetched.stderr.trim()}`)
  }

  /**
   * The ref a ticket starts from: the remote's branch when it is ahead of the local one, as a ticket that merged itself
   * landed on the remote only (ADR-0041). A checkout without a remote starts from its own. A remote that cannot be
   * reached is an error.
   */
  const freshest = (from: BranchName) =>
    oneFetchAtATime(async () => {
      if (!(await fetchBranch(from))) {
        return from
      }
      if (!(await hasBranch(from))) {
        return `origin/${from}`
      }
      const behind = await exec('git', { args: ['merge-base', '--is-ancestor', from, `origin/${from}`], cwd: root })
      return behind.code === 0 ? `origin/${from}` : from
    })

  const ticketBranchesOf = async (
    checkout: WorkingCopyRef,
    ticket: TicketId,
  ): Promise<{ branch: BranchName; from: string | undefined }> => {
    const { actorId, baseBranch } = checkout
    const branch = checkout.branch ?? naming.ticketBranch(actorId.feature, ticket)
    // A branch the checkout has needs no base: a released ticket's worktree comes back on it.
    if (await hasBranch(branch)) {
      return { branch, from: undefined }
    }
    if (await oneFetchAtATime(() => fetchBranch(branch))) {
      await inRoot('branch', '-q', '--track', branch, `origin/${branch}`)
      return { branch, from: undefined }
    }
    if (baseBranch === undefined) {
      throw new NoBranchError(
        `${actorId.label} of feature ${actorId.feature} has no branch and no base branch to start it from`,
      )
    }
    return { branch, from: await freshest(baseBranch) }
  }

  const namedBranchesOf = async (feature: FeatureName): Promise<BranchName[]> => {
    const glob = naming.featureBranchGlob(feature)
    await oneFetchAtATime(() =>
      exec('git', { args: ['fetch', '-q', 'origin', `+refs/heads/${glob}:refs/remotes/origin/${glob}`], cwd: root }),
    )
    const refs = (
      await inRoot('for-each-ref', '--format=%(refname)', `refs/heads/${glob}`, `refs/remotes/origin/${glob}`)
    ).stdout
      .split('\n')
      .filter(Boolean)
    return [...new Set(refs.map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, '')))].map((name) =>
      BranchName.parse(name),
    )
  }

  const featureBranchesOf = async (
    checkout: WorkingCopyRef,
  ): Promise<{ branch: BranchName; from: string | undefined }> => {
    const { baseBranch } = checkout
    const { feature } = checkout.actorId
    // A feature without a named branch in its request takes the one a step named, if any (IDR branches-and-pull-requests), the
    // checkout's or the one another checkout pushed. A checkout without a remote, or offline, has only its own.
    const named = await namedBranchesOf(feature)
    if (checkout.branch === undefined && named.length > 1) {
      throw new Error(`several branches for feature ${feature}: ${named.join(', ')}`)
    }
    const branch = checkout.branch ?? named[0] ?? naming.featureBranch(feature)
    // A named branch only the remote has comes back as a local branch that tracks it.
    if (named.includes(branch) && !(await hasBranch(branch))) {
      await inRoot('branch', '-q', '--track', branch, `origin/${branch}`)
    }
    // A branch the checkout has needs no base. A new one starts from the feature's base branch, which must exist.
    if (await hasBranch(branch)) {
      return { branch, from: undefined }
    }
    if (baseBranch === undefined) {
      throw new NoBranchError(`feature ${feature} has no branch and no base branch to start it from`)
    }
    const from = await freshest(baseBranch)
    if ((await exec('git', { args: ['rev-parse', '--verify', '-q', `${from}^{commit}`], cwd: root })).code !== 0) {
      throw new ConfigError(`feature ${feature} starts from ${baseBranch}, which ${root} has no branch of`)
    }
    return { branch, from }
  }

  /** The branch a new worktree is on, and the one it starts from when the branch is new. */
  const branchesOf = (checkout: WorkingCopyRef): Promise<{ branch: BranchName; from: string | undefined }> =>
    checkout.actorId.ticket === undefined
      ? featureBranchesOf(checkout)
      : ticketBranchesOf(checkout, checkout.actorId.ticket)

  return { inRoot, hasBranch, oneFetchAtATime, branchesOf }
}

async function git(cwd: string, args: string[]): Promise<Exec> {
  const result = await exec('git', { args, cwd })
  if (result.code !== 0) {
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`)
  }
  return result
}
