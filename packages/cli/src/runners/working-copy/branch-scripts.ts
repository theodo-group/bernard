import type { BranchName } from '@bernard/contracts/ids'
import { excludeFilesFromGit } from '#cli/runners/git/exclude.ts'
import type { Place } from '#cli/runners/git/git.ts'
import { quote } from '#cli/runners/shell.ts'

type TicketBranches = Place['ticketBranches']

/**
 * A script that sets `rc` to what `git ls-remote --exit-code` says of the branch: 0 when it is on the remote, 2 when
 * it is not. Any other code is a remote that could not be asked, and ends the script with git's message.
 */
const askRemote = (branch: BranchName) => askRemoteFor(quote(branch))

const askRemoteFor = (word: string) =>
  [
    `rc=0; git ls-remote --exit-code -q --heads origin ${word} >/dev/null 2>&1 || rc=$?`,
    'if [ "$rc" -ne 0 ] && [ "$rc" -ne 2 ]; then echo "the remote could not be asked for the branch" >&2; exit 1; fi',
  ].join('\n')

export const askRemoteIfAny = (branch: BranchName) =>
  ['git remote get-url origin >/dev/null 2>&1 || exit 0', askRemote(branch)].join('\n')

const fetchOrFail = (branch: BranchName) =>
  `git fetch -q origin ${quote(branch)} || { echo ${quote(`the fetch of ${branch} failed`)} >&2; exit 1; }`

/**
 * A script that gives a ticket's working copy the feature's plan and tickets when its branch lacks them, as untracked
 * files its own git excludes: a ticket cut from the base branch has none (ADR-0051), and its pull request holds no document.
 */
export function withFeatureDocuments(
  ticketBranches: TicketBranches,
  { folder, featureBranch }: { folder: string; featureBranch: BranchName },
): string {
  const fetch =
    ticketBranches === 'local' ? `ref=${quote(featureBranch)}` : `${fetchOrFail(featureBranch)}\nref=FETCH_HEAD`
  return [
    `if git cat-file -e ${quote(`HEAD:${folder}`)} 2>/dev/null; then exit 0; fi`,
    fetch,
    'files=()',
    `while IFS= read -r -d '' file; do case "$file" in */.pipeline/*) ;; *) files+=("$file") ;; esac; done < <(git ls-tree -r -z --name-only "$ref" -- ${quote(folder)} 2>/dev/null)`,
    `if [ "\${#files[@]}" -eq 0 ]; then exit 0; fi`,
    ...excludeFilesFromGit,
    `git --literal-pathspecs archive "$ref" -- "\${files[@]}" | tar -x`,
  ].join('\n')
}

/** The base branch, as the working copies see it: the remote's on Coder, freshly fetched in the script. */
export const baseRef = (ticketBranches: TicketBranches, baseBranch: BranchName) =>
  ticketBranches === 'local'
    ? // The freshest base, as a new feature is cut: the remote's when it is ahead of the local branch or the only one.
      [
        `base=${quote(baseBranch)}; git rev-parse --verify -q ${quote(`refs/heads/${baseBranch}`)} >/dev/null || base=${quote(`origin/${baseBranch}`)}`,
        `if git fetch -q origin ${quote(`+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`)} 2>/dev/null && git merge-base --is-ancestor "$base" ${quote(`origin/${baseBranch}`)} 2>/dev/null; then base=${quote(`origin/${baseBranch}`)}; fi`,
      ].join('\n')
    : `base=${quote(`origin/${baseBranch}`)}`

export const fetchBase = (ticketBranches: TicketBranches, baseBranch: BranchName) =>
  ticketBranches === 'remote' ? [`git fetch -q origin ${quote(baseBranch)}`] : []
