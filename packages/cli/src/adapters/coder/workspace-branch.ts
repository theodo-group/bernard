import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import { type Checkout, GIT_SCRIPT_TIMEOUT } from '#cli/runners/git/git.ts'
import { quote } from '#cli/runners/shell.ts'
import { ssh } from './ssh.ts'
import type { WorkspaceBranches } from './workspace.ts'

/**
 * The branch a workspace is on, and the one it starts from when the remote has none. A request names them. A
 * record's owner does not: a ticket's workspace is on the ticket's branch, and a feature's on its unnamed one.
 */
export function branchesOf(naming: BranchNaming, checkout: Checkout): WorkspaceBranches {
  const { feature, ticket, branch, baseBranch } = checkout
  if (ticket !== undefined) {
    return { branch: branch ?? naming.ticketBranch(feature, ticket), base: baseBranch, withDb: true }
  }
  return { branch: branch ?? naming.featureBranch(feature), base: baseBranch, withDb: false }
}

/**
 * A reused workspace keeps the branch it was built on, which can be another one than the run expects, such as
 * a feature's workspace built on the base branch before ADR-0029: the run stops instead of writing there.
 */
export async function assertBranch(
  { env, name, naming }: { env: Record<string, string | undefined>; name: string; naming: BranchNaming },
  checkout: Checkout,
): Promise<void> {
  const { code, stdout, stderr, timedOut } = await ssh(
    { env, workspace: name },
    { script: 'set -euo pipefail\ncd ~/work\ngit branch --show-current', timeout: GIT_SCRIPT_TIMEOUT },
  )
  if (code !== 0) {
    throw new Error(`the branch of ${name} cannot be read: ${timedOut ? 'timed out' : stderr.trim()}`)
  }
  const current = stdout.trim()
  const { branch } = branchesOf(naming, checkout)
  const unnamedFeature = checkout.ticket === undefined && checkout.branch === undefined
  const expected = unnamedFeature ? `${branch} or ${naming.featureBranchPrefix(checkout.feature)}<slug>` : branch
  const matches = unnamedFeature
    ? current === branch || naming.branchSlug(checkout.feature, current) !== undefined
    : current === branch
  if (!matches) {
    throw new Error(
      `workspace ${name} is on ${current || 'no branch'}, expected ${expected}: delete it with coder delete ${name} --yes`,
    )
  }
}

export async function adoptNamedBranch(
  { env, name, naming }: { env: Record<string, string | undefined>; name: string; naming: BranchNaming },
  feature: FeatureName,
): Promise<void> {
  const { code, stderr, timedOut } = await ssh(
    { env, workspace: name },
    { script: `set -euo pipefail\ncd ~/work\n${adoptFeatureBranch(naming, feature)}`, timeout: GIT_SCRIPT_TIMEOUT },
  )
  if (code !== 0) {
    throw new Error(`the feature's branch in ${name} cannot be checked out: ${timedOut ? 'timed out' : stderr.trim()}`)
  }
}

/** Checks out the feature's named branch from the remote, when the working copy is on its unnamed one. */
export function adoptFeatureBranch(naming: BranchNaming, feature: FeatureName): string {
  const unnamed = quote(naming.featureBranch(feature))
  return [
    `[ "$(git branch --show-current)" = ${unnamed} ] || exit 0`,
    `prefix=${quote(naming.featureBranchPrefix(feature))}`,
    // Warning: a branch that adds only a number is the unnamed one of another feature (isNamedFeatureBranch).
    `named=$(git ls-remote --heads origin ${quote(naming.featureBranchGlob(feature))} | sed 's#.*refs/heads/##' | while read -r branch; do case "\${branch#"$prefix"}" in *[!0-9]*) echo "$branch" ;; esac; done)`,
    '[ -n "$named" ] || exit 0',
    '[ "$(printf \'%s\\n\' "$named" | wc -l)" -eq 1 ] || { echo "several branches for the feature: $named" >&2; exit 1; }',
    'git fetch -q origin "+refs/heads/$named:refs/remotes/origin/$named"',
    'git checkout -q -B "$named" --track "origin/$named"',
  ].join('\n')
}
