import { BranchName } from '@bernard/contracts/ids'
import { isMovedBase, LAND_ROUNDS } from '#cli/runners/push-scripts.ts'
import type { Tools } from './delivery.ts'

export async function preflight(tools: Tools): Promise<BranchName> {
  const branch = await currentBranch(tools)

  // The pathspec starts at the root of the repository, whatever the folder the command runs in.
  const status = await tools.git('-c', 'core.quotePath=false', 'status', '--porcelain', '--', ':(top)')
  const paths = status.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3))
  if (paths.length > 0) {
    tools.failed({
      class: 'uncommitted',
      error: `Uncommitted changes remain, modified or untracked: ${paths.join(' ')}. Commit them in atomic commits, or ignore them.`,
    })
  }

  return branch
}

async function currentBranch(tools: Tools): Promise<BranchName> {
  const { base } = tools.options
  const head = await tools.git('symbolic-ref', '--short', '-q', 'HEAD')
  if (head.code !== 0) {
    tools.usage('refusing to deliver from a detached HEAD')
  }
  const branch = BranchName.parse(head.stdout.trim())
  if (branch === base || branch === 'main') {
    tools.usage(`refusing to deliver from ${branch}`)
  }
  return branch
}

/** A branch of origin, at the commit just fetched. */
export interface FetchedBranch {
  name: BranchName
  commit: string
}

// Warning: the worktrees of the tickets in parallel share the refs of origin, and each delivers in a process of its own:
// two fetches that update the same ref collide on its lock. This one writes FETCH_HEAD only, which each worktree has to itself.
export async function fetchBranch(tools: Tools, name: BranchName): Promise<FetchedBranch | undefined> {
  const ref = `refs/heads/${name}`
  const fetched = await tools.git('fetch', '--quiet', '--no-tags', '--refmap=', 'origin', ref)
  if (fetched.code === 0) {
    return { name, commit: (await tools.git('rev-parse', 'FETCH_HEAD')).stdout.trim() }
  }
  if ((await tools.git('ls-remote', '--exit-code', '--quiet', '--heads', 'origin', ref)).code === 2) {
    return undefined
  }
  tools.showStderr(fetched.stderr)
  return tools.blocked('the fetch of origin failed, with the message above')
}

export async function fetchBase(tools: Tools): Promise<FetchedBranch> {
  const { base } = tools.options
  return (await fetchBranch(tools, base)) ?? tools.blocked(`the branch ${base} is not on origin`)
}

/** Whether the branch's commits are all on origin's `of`: it was merged already. */
export async function isMerged(tools: Tools, of: FetchedBranch): Promise<boolean> {
  return (await tools.git('merge-base', '--is-ancestor', 'HEAD', of.commit)).code === 0
}

/** Whether the branch, with `of` merged in, has the same files as origin's `of`: it landed already, for instance squashed. */
export async function isLanded(tools: Tools, of: FetchedBranch): Promise<boolean> {
  return (await tools.git('diff', '--quiet', 'HEAD', of.commit)).code === 0
}

/** Merges the branch back in, so that the delivered one is up to date with it: a conflict aborts the merge and sends back to the step that resolves it. */
export async function mergeBase(tools: Tools, { of, into }: { of: FetchedBranch; into: BranchName }) {
  const message = `Merge remote-tracking branch 'origin/${of.name}' into ${into}`
  const merged = await tools.git('merge', '--no-edit', '-m', message, of.commit)
  if (merged.code === 0) {
    return
  }
  tools.showStderr(merged.stderr)
  const conflicts = (await tools.git('-c', 'core.quotePath=false', 'diff', '--name-only', '--diff-filter=U')).stdout
    .split('\n')
    .filter(Boolean)
  await abortMerge(tools, of.name)
  if (conflicts.length === 0) {
    tools.blocked(
      `merging origin/${of.name} failed without a conflict, with the message above (for instance a missing git identity, or a hook that refuses the merge)`,
    )
  }
  tools.failed({
    class: 'conflict',
    error: `merging origin/${of.name} conflicts in: ${conflicts.join(' ')} (already aborted)`,
  })
}

async function abortMerge(tools: Tools, of: BranchName) {
  if ((await tools.git('rev-parse', '--verify', '--quiet', 'MERGE_HEAD')).code !== 0) {
    return
  }
  const abort = await tools.git('merge', '--abort')
  if (abort.code !== 0) {
    tools.showStderr(abort.stderr)
    tools.blocked(`merging origin/${of} failed and the merge could not be aborted: run 'git merge --abort' by hand`)
  }
}

// The branch is pushed by its name, never by whatever upstream git has recorded for it.
export async function pushBranch(tools: Tools, branch: BranchName) {
  const pushed = await tools.git('push', '--quiet', '-u', 'origin', `HEAD:refs/heads/${branch}`)
  if (pushed.code !== 0) {
    tools.showStderr(pushed.stderr)
    tools.blocked(`the push of ${branch} failed, with the message above`)
  }
  tools.options.out(`pushed ${branch}`)
}

export async function headCommit(tools: Tools): Promise<string> {
  return (await tools.git('rev-parse', 'HEAD')).stdout.trim()
}

// The branch lands on the base by a fast-forward push. A push the remote refuses because the base moved
// (another ticket landed) is fetched, merged and tried again, never forced; any other refusal stops at once.
// Warning: the merge makes a commit no check ran on, so `merged` runs before the next try: the wait for its checks.
export async function land(
  tools: Tools,
  { branch, merged }: { branch: BranchName; merged: (round: number) => Promise<void> },
) {
  const { base } = tools.options
  for (let round = 1; round <= LAND_ROUNDS; round++) {
    const pushed = await tools.git('push', '--quiet', 'origin', `HEAD:refs/heads/${base}`)
    if (pushed.code === 0) {
      tools.options.out(`landed on ${base}`)
      return
    }
    if (!isMovedBase(pushed.stderr)) {
      tools.showStderr(pushed.stderr)
      tools.blocked(
        `the push of ${branch} to ${base} was refused, with the message above (for instance the branch is protected)`,
      )
    }
    await mergeBase(tools, { of: await fetchBase(tools), into: branch })
    await pushBranch(tools, branch)
    await merged(round)
  }
  tools.blocked(`${base} moved ${LAND_ROUNDS} times while landing ${branch}`)
}
